"""CLI tests using only disposable local databases and the standard library."""
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).with_name('export_final_summary.py')


class ExportTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / 'private #1?.sqlite3'
        self.sql('''
            CREATE TABLE users(id TEXT PRIMARY KEY, session_hash TEXT);
            CREATE TABLE demo_users(user_id TEXT PRIMARY KEY, display_name TEXT);
            CREATE TABLE votes(user_id TEXT, question_id TEXT, PRIMARY KEY(user_id,question_id));
        ''')

    def sql(self, script):
        with closing(sqlite3.connect(self.path)) as db:
            db.executescript(script)
            db.commit()

    def run_cli(self):
        return subprocess.run([sys.executable, str(SCRIPT), '--db', str(self.path)],
                              capture_output=True, text=True)

    def test_only_retained_non_demo_counts_and_no_db_changes(self):
        self.sql('''
            INSERT INTO users VALUES ('qa-looking-private','private-hash'),
                ('private-reset','h2'), ('private-idle','h3'), ('private-seed','h4');
            INSERT INTO demo_users VALUES ('private-seed','private-name');
            INSERT INTO votes VALUES ('qa-looking-private','private-q1'),
                ('qa-looking-private','private-q2'), ('private-reset','private-q1'),
                ('private-seed','private-q2');
            DELETE FROM votes WHERE user_id='private-reset';
        ''')
        before = self.path.read_bytes()
        result = self.run_cli()
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report['counts'], {
            'accounts': 3, 'accounts_with_retained_votes': 1, 'retained_vote_rows': 2})
        self.assertEqual(report['report'], 'final_descriptive_snapshot')
        self.assertIn('QA', report['scope'])
        self.assertIn('not first-card conversion', report['interpretation'])
        self.assertNotIn('private', result.stdout + result.stderr)
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(list(self.path.parent.iterdir()), [self.path])

    def test_demo_only_snapshot_is_all_zeros(self):
        self.sql("INSERT INTO users VALUES ('x','y'); INSERT INTO demo_users VALUES ('x','z'); "
                 "INSERT INTO votes VALUES ('x','q');")
        result = self.run_cli()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(list(json.loads(result.stdout)['counts'].values()), [0, 0, 0])

    def test_missing_demo_marker_fails_closed(self):
        self.sql('DROP TABLE demo_users;')
        self.assert_rejected()

    def test_missing_input_does_not_create_database(self):
        self.path.unlink()
        self.assert_rejected()
        self.assertFalse(self.path.exists())

    def test_sidecar_rejected_instead_of_reading_stale_totals(self):
        Path(str(self.path) + '-wal').touch()
        self.assert_rejected()

    def assert_rejected(self):
        result = self.run_cli()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, '')
        self.assertNotIn('private', result.stderr)


if __name__ == '__main__':
    unittest.main()
