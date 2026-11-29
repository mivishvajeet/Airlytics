"""Verify CI runs local tests and cloud deployment stays disabled."""

from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = ROOT / ".github" / "workflows"


class TestGitHubWorkflows(unittest.TestCase):
    def test_ci_workflow_exists_and_runs_local_validation(self):
        ci = WORKFLOWS / "ci.yml"
        self.assertTrue(ci.exists())
        content = ci.read_text(encoding="utf-8")
        self.assertIn("pull_request:", content)
        self.assertIn("spark/tests", content)
        self.assertIn("dbt build", content)
        self.assertIn("contents: read", content)

    def test_cloud_deployment_is_disabled_for_free_local_project(self):
        cd = WORKFLOWS / "cd.yml"
        self.assertTrue(cd.exists())
        content = cd.read_text(encoding="utf-8").lower()
        self.assertIn("workflow_dispatch", content)
        self.assertNotIn("push:", content)
        self.assertNotIn("pull_request:", content)
        self.assertNotIn("terraform apply", content)
        self.assertNotIn("google-github-actions/auth", content)


if __name__ == "__main__":
    unittest.main()
