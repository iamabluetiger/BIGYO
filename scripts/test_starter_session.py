"""Local reproduction only: an in-process test client and isolated disposable DB."""
from fastapi.testclient import TestClient
from server import COOKIE, create_app


def test_new_cookie_signal_only_on_session(tmp_path):
    header = 'X-Bigyo-New-Session'
    with TestClient(create_app(tmp_path / 'fixture.sqlite3'), headers={'X-Bigyo-Client': 'web'}) as client:
        first = client.post('/api/session')
        assert first.status_code == 200 and first.headers[header] == 'true'
        uid, order = first.json()['userId'], first.json()['order']
        assert len(order) == len(set(order)) == 1000
        result = client.post('/api/votes', json={'question_id': 'number-ai-01', 'choice': 'B'})
        assert result.json()['poll'] == {'A': 0, 'B': 1, 'demoCount': 0}
        assert header not in result.headers
        resumed = client.post('/api/session')
        assert resumed.headers[header] == 'false' and resumed.json()['userId'] == uid
        assert resumed.json()['order'] == order and resumed.json()['votes']['number-ai-01']['choice'] == 'B'
        assert header not in client.get('/api/state').headers
        client.cookies.clear()
        client.cookies.set(COOKIE, 'stale' * 9)
        replacement = client.post('/api/session')
        assert replacement.headers[header] == 'true' and replacement.json()['userId'] != uid
