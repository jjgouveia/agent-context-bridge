# Testes do cli/sync-agent-context.py contra HOMEs descartáveis.
# Rodar: python3 -m unittest discover -s cli -p "test_*.py"
#
# O script roda tudo no nível de módulo, então cada caso o executa como
# subprocesso com HOME apontando para uma pasta temporária.
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent / "sync-agent-context.py"


def run_sync(home: Path, claude_config_dir=None):
    env = {k: v for k, v in os.environ.items() if k != "CLAUDE_CONFIG_DIR"}
    env["HOME"] = str(home)
    env["USERPROFILE"] = str(home)
    if claude_config_dir is not None:
        env["CLAUDE_CONFIG_DIR"] = claude_config_dir
    out = subprocess.run([sys.executable, str(SCRIPT)], env=env, cwd=str(home),
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr
    return out.stdout


def seed_claude(d: Path, state: Path):
    d.mkdir(parents=True, exist_ok=True)
    (d / "settings.json").write_text("{}", encoding="utf-8")
    state.write_text(json.dumps({"numStartups": 1}), encoding="utf-8")


def hook_count(settings: Path) -> int:
    data = json.loads(settings.read_text(encoding="utf-8"))
    return json.dumps(data.get("hooks", {}).get("SessionStart", [])).count("agent-bootstrap.md")


class SyncClaudeConfigDir(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory(prefix="acb-cli-")
        self.home = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def test_sem_variavel_usa_home_claude(self):
        seed_claude(self.home / ".claude", self.home / ".claude.json")
        run_sync(self.home)
        self.assertIn("agent-bootstrap.md", (self.home / ".claude" / "CLAUDE.md").read_text(encoding="utf-8"))
        self.assertEqual(hook_count(self.home / ".claude" / "settings.json"), 1)
        state = json.loads((self.home / ".claude.json").read_text(encoding="utf-8"))
        self.assertIn("agent-context-bridge", state["mcpServers"])
        self.assertEqual(state["numStartups"], 1)
        if sys.platform != "win32":
            settings = (self.home / ".claude" / "settings.json").read_text(encoding="utf-8")
            self.assertNotIn("cmd.exe", settings, "hook POSIX fora do Windows")

    def test_com_variavel_grava_na_pasta_configurada(self):
        work = self.home / ".claude-work"
        seed_claude(work, work / ".claude.json")
        (self.home / ".claude").mkdir()
        legado = "# regras antigas em ~/.claude\n"
        (self.home / ".claude" / "CLAUDE.md").write_text(legado, encoding="utf-8")
        (self.home / ".claude.json").write_text("{}", encoding="utf-8")

        out = run_sync(self.home, "~/.claude-work")  # ~ literal: o script expande

        self.assertIn("agent-bootstrap.md", (work / "CLAUDE.md").read_text(encoding="utf-8"))
        self.assertEqual(hook_count(work / "settings.json"), 1)
        state = json.loads((work / ".claude.json").read_text(encoding="utf-8"))
        self.assertIn("agent-context-bridge", state["mcpServers"])
        self.assertEqual((self.home / ".claude" / "CLAUDE.md").read_text(encoding="utf-8"), legado)
        self.assertEqual((self.home / ".claude.json").read_text(encoding="utf-8"), "{}")
        self.assertFalse((self.home / ".claude" / "settings.json").exists())
        self.assertIn("CLAUDE_CONFIG_DIR ativo", out)
        self.assertIn("regras antigas", (self.home / ".agents" / "agent-bootstrap.md").read_text(encoding="utf-8"))

    def test_idempotente_com_e_sem_variavel(self):
        for ccd, d, state in [(None, ".claude", ".claude.json"),
                              ("~/.claude-work", ".claude-work", ".claude-work/.claude.json")]:
            with self.subTest(CLAUDE_CONFIG_DIR=ccd):
                home = Path(tempfile.mkdtemp(prefix="acb-cli-idem-", dir=self.home))
                seed_claude(home / d, home / state)
                run_sync(home, ccd)
                files = [home / d / "CLAUDE.md", home / d / "settings.json", home / state]
                first = [f.read_text(encoding="utf-8") for f in files]
                out = run_sync(home, ccd)
                self.assertEqual([f.read_text(encoding="utf-8") for f in files], first)
                self.assertEqual(hook_count(home / d / "settings.json"), 1)
                self.assertEqual((home / d / "CLAUDE.md").read_text(encoding="utf-8").count("agent-bootstrap.md"), 1)
                self.assertNotIn("[FIXED", out)
                self.assertNotIn("[CREATED", out)

    @unittest.skipIf(sys.platform == "win32", "reparo só vale fora do Windows")
    def test_repara_hook_cmd_exe_gravado_por_versao_antiga(self):
        seed_claude(self.home / ".claude", self.home / ".claude.json")
        boot = self.home / ".agents" / "agent-bootstrap.md"
        old = {"hooks": {"SessionStart": [{"hooks": [{
            "type": "command", "command": "C:\\WINDOWS\\System32\\cmd.exe",
            "args": ["/d", "/c", "type", str(boot)], "timeout": 5}]}]}}
        (self.home / ".claude" / "settings.json").write_text(json.dumps(old), encoding="utf-8")
        run_sync(self.home)
        settings = (self.home / ".claude" / "settings.json").read_text(encoding="utf-8")
        self.assertNotIn("cmd.exe", settings)
        self.assertEqual(hook_count(self.home / ".claude" / "settings.json"), 1)


if __name__ == "__main__":
    unittest.main()
