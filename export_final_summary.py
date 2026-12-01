"""Export aggregate counts from a standalone, offline BIGYO final SQLite backup."""
import argparse
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import sys


def summarize(db_path):
    path = Path(db_path).resolve(strict=True)
    if not path.is_file() or any(Path(str(path) + suffix).exists()
                                 for suffix in ('-wal', '-shm', '-journal')):
        raise ValueError('A standalone SQLite backup without sidecars is required.')

    # immutable prevents SQLite from creating WAL/SHM sidecars. The input must
    # be a completed offline backup, not a copy of just the main file of a live DB.
    uri = path.as_uri() + '?mode=ro&immutable=1'
    with closing(sqlite3.connect(uri, uri=True)) as db:
        db.execute('PRAGMA query_only=ON')
        # No fallback if demo_users is missing: its membership defines exclusion.
        accounts, voting_accounts, votes = db.execute('''
            WITH eligible AS (
                SELECT u.id FROM users AS u
                WHERE NOT EXISTS (SELECT 1 FROM demo_users AS d WHERE d.user_id = u.id)
            )
            SELECT (SELECT COUNT(*) FROM eligible), COUNT(DISTINCT v.user_id), COUNT(*)
            FROM votes AS v JOIN eligible AS e ON e.id = v.user_id
        ''').fetchone()

    return {
        'report': 'final_descriptive_snapshot',
        'counts': {
            'accounts': accounts,
            'accounts_with_retained_votes': voting_accounts,
            'retained_vote_rows': votes,
        },
        'scope': 'Accounts in the final database, not unique people. Marked demo accounts and their votes are excluded. QA accounts cannot be distinguished and may be included.',
        'interpretation': 'Reset deletes votes but keeps the account. These counts describe retained rows only, not first-card conversion or historical participation. Separate from the midterm pilot; not a confirmatory hypothesis test.',
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--db', type=Path, required=True,
                        help='completed standalone SQLite backup (not a live DB or raw WAL-mode file copy)')
    args = parser.parse_args()
    try:
        result = summarize(args.db)
    except (OSError, ValueError, sqlite3.Error):
        # Never include input paths, DB content, or other identifying details in errors.
        print('Export failed. Supply a readable, standalone final backup with users, votes and demo_users.',
              file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main())
