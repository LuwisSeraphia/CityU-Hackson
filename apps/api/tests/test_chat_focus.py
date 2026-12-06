from fastapi.testclient import TestClient

from app.local_demo import LocalDemoProvider, create_local_demo


def test_explicit_focus_is_scoped_and_citable(tmp_path, monkeypatch):
    quote = '重复的句子'
    excerpt = '😀开头。' + quote
    future = '未读结局'
    answers = []
    async def respond(self, messages, **options):
        answers.append(messages[0]['content'])
        return {'role': 'assistant', 'content': '这句承接前文。[reading:1]'}

    monkeypatch.setattr(LocalDemoProvider, 'chat', respond)
    app = create_local_demo(tmp_path / 'chat.sqlite', 'test')
    with TestClient(app, headers={'Authorization': 'Bearer test'}) as client:
        assert client.get('/api/v1/health/ready').json()['supports_reading_focus'] is True
        cid = client.post('/api/v1/conversations', json={}).json()['id']
        focus = {'origin':'browser', 'document_id':'article', 'version':'v1',
                 'title':'同名', 'intent':'resume', 'passages':[{'offset':0,'text':excerpt,
                 'quote':quote, 'quote_offset':5, 'label':'第 1 段'}]}
        body = {'conversation_id':cid,'request_id':'focus','text':'接着读','recall_reading':True,
                'memory_policy_override':'skip','reading_focus':focus}
        invalid = client.post('/api/v1/agent/runs', json={**body, 'reading_focus': {**focus, 'passages': []}})
        assert invalid.status_code == 422
        assert invalid.json()['error']['code'] == 'INVALID_READING_FOCUS'
        run = client.post('/api/v1/agent/runs', json=body)
        assert run.status_code == 202, run.text
        rid = run.json()['run_id']
        assert 'SUCCEEDED' in client.get(f'/api/v1/agent/runs/{rid}/events').text
        assert excerpt in answers[0] and future not in answers[0] and '另一篇的材料' not in answers[0]
        evidence = client.get(f'/api/v1/evidence/run:{rid}:reading:1').json()
        assert evidence['text'] == excerpt and evidence['anchor']['offset'] == 5
        assert evidence['anchor']['version'] == 'v1'
        assert client.post('/api/v1/agent/runs',json={**body,'request_id':'off','recall_reading':False}).status_code == 422
        focus['passages'][0]['text'] = '伪造的材料'
        assert client.post('/api/v1/agent/runs',json={**body,'request_id':'wrong'}).status_code == 409


def test_graph_context_reaches_demo_only_with_reading_enabled(tmp_path):
    relation = '《读博》归在「教育」。你为它连过这些节点：《追手记》。'
    with TestClient(create_local_demo(tmp_path / 'graph.sqlite', 'test'),
                    headers={'Authorization': 'Bearer test'}) as client:
        for enabled in (True, False):
            cid = client.post('/api/v1/conversations', json={}).json()['id']
            body = {'conversation_id': cid, 'request_id': cid, 'text': '聊聊博士生失败',
                    'graph_context': relation, 'recall_reading': enabled}
            run = client.post('/api/v1/agent/runs', json=body)
            assert run.status_code == 202
            assert 'SUCCEEDED' in client.get('/api/v1/agent/runs/' + run.json()['run_id'] + '/events').text
            messages = client.get('/api/v1/conversations/' + cid).json()['messages']
            assert any(relation in m['text'] for m in messages if m['role'] == 'assistant') == enabled
