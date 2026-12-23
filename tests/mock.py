#!/usr/bin/env python3
"""Small host substitutes for OpenWrt commands in control flow tests."""
import json
import fcntl
import os
import pathlib
import re
import shutil
import subprocess
import sys
import time
from urllib.parse import unquote, urlsplit

name = pathlib.Path(sys.argv[0]).name
root = pathlib.Path(os.environ['MOCK_ROOT'])
db = root / 'uci.json'

def load():
    return json.loads(db.read_text())

def save(value):
    db.write_text(json.dumps(value))

def state_dir():
    return pathlib.Path(os.environ.get('SB_STATE', str(root / 'state')))

def write_probe_state():
    state_dir().mkdir(parents=True, exist_ok=True)
    (root / 'probe-pid').write_text('4343')
    (state_dir() / 'score-probe.api').write_text('url=http://127.0.0.1:19090\nsecret=test-secret\n')

def clear_probe_state():
    (root / 'probe-pid').unlink(missing_ok=True)
    (state_dir() / 'score-probe.api').unlink(missing_ok=True)

if name == 'uci':
    args = [x for x in sys.argv[1:] if x != '-q']
    command = args[0]
    if command == 'get':
        key = args[1].replace('singbox.', '', 1)
        value = load().get(key)
        if value is None:
            sys.exit(1)
        print(value)
    elif command == 'set':
        key, value = args[1].split('=', 1)
        data = load()
        data[key.replace('singbox.', '', 1)] = value
        save(data)
    elif command == 'delete':
        key = args[1].replace('singbox.', '', 1)
        data = load()
        for item in list(data):
            if item == key or item.startswith(key + '.'):
                del data[item]
        save(data)
    elif command == 'commit':
        pass
    else:
        sys.exit(1)
elif name == 'jsonfilter':
    args = sys.argv[1:]
    value = json.loads(pathlib.Path(args[args.index('-i') + 1]).read_text()) if '-i' in args else json.load(sys.stdin)
    expression = args[args.index('-e') + 1] if '-e' in args else args[args.index('-t') + 1]
    if '-t' in args:
        print('object' if isinstance(value, dict) else 'array' if isinstance(value, list) else type(value).__name__)
    elif expression == '@':
        print(json.dumps(value))
    elif expression == '@.*.instances.*.pid':
        for service in value.values():
            for instance in service.get('instances', {}).values():
                if instance.get('pid'):
                    print(instance['pid'])
    elif expression == '@.outbounds[*].type':
        for item in value.get('outbounds', []):
            print(item.get('type', ''))
    elif expression == '@.board_name':
        print(value['board_name'])
    else:
        key = re.sub(r'\[(\d+)\]', r'.\1', expression.removeprefix('@.'))
        try:
            for part in key.split('.'):
                value = value[int(part)] if isinstance(value, list) else value[part]
        except (KeyError, IndexError, TypeError, ValueError):
            sys.exit(1)
        print(str(value).lower() if isinstance(value, bool) else value)
elif name == 'ubus':
    instances = {}
    if (root / 'pid').exists() and (root / 'pid').read_text().strip():
        instances['main'] = {'pid': int((root / 'pid').read_text().strip())}
    if (root / 'probe-pid').exists() and (root / 'probe-pid').read_text().strip():
        instances['score_probe'] = {'pid': int((root / 'probe-pid').read_text().strip())}
    print(json.dumps({'singbox': {'instances': instances}}))
elif name == 'sing-box':
    if sys.argv[1] == 'api':
        if (root / 'probe-down').exists():
            sys.exit(7)
        args = sys.argv[2:]
        secret = os.environ.get('BOX_API_SECRET', '')
        if '--secret' in args:
            idx = args.index('--secret')
            secret = args[idx + 1] if idx + 1 < len(args) else ''
        expected = os.environ.get('MOCK_PROBE_SECRET', 'test-secret')
        if expected and secret != expected:
            sys.exit(1)
        if 'version' in args:
            print('1.14.10')
            sys.exit(0)
        if 'group' in args and 'urltest' in args:
            sys.exit(0)
        sys.exit(1)
    elif sys.argv[1] == 'version':
        print('sing-box version 1.14.10')
    elif sys.argv[1] == 'check':
        path = pathlib.Path(sys.argv[sys.argv.index('-c') + 1])
        try:
            value = json.loads(path.read_bytes())
            if not isinstance(value, dict):
                sys.exit(1)
        except (ValueError, UnicodeDecodeError):
            sys.exit(1)
    else:
        sys.exit(1)
elif name == 'init':
    action = sys.argv[1]
    if action == 'enabled':
        sys.exit(0 if (root / 'enabled').exists() else 1)
    if action in ('start', 'restart'):
        count = root / 'restart-count'
        count.write_text(str(int(count.read_text()) + 1 if count.exists() else 1))
        if (root / 'fail-next-restart').exists():
            (root / 'fail-next-restart').unlink()
            (root / 'pid').unlink(missing_ok=True)
            clear_probe_state()
            sys.exit(1)
        if (root / 'delay-next-start').exists():
            (root / 'delay-next-start').unlink()
            code = (
                'import pathlib,time; time.sleep(1); '
                'pathlib.Path(%r).write_text("4242"); '
                'pathlib.Path(%r).write_text("4343"); '
                'p=pathlib.Path(%r); p.parent.mkdir(parents=True,exist_ok=True); '
                'p.write_text("url=http://127.0.0.1:19090\\nsecret=test-secret\\n")'
            ) % (str(root / 'pid'), str(root / 'probe-pid'), str(state_dir() / 'score-probe.api'))
            subprocess.Popen([sys.executable, '-c', code], start_new_session=True)
        else:
            (root / 'pid').write_text('4242')
            if (root / 'fail-next-probe').exists():
                (root / 'fail-next-probe').unlink()
                clear_probe_state()
            else:
                write_probe_state()
    elif action == 'stop':
        (root / 'pid').unlink(missing_ok=True)
        clear_probe_state()
    elif action == 'enable':
        (root / 'enabled').touch()
    elif action == 'disable':
        (root / 'enabled').unlink(missing_ok=True)
    else:
        sys.exit(1)
elif name == 'ucode':
    args = sys.argv[1:]
    if len(args) >= 4 and args[1] == 'ready':
        if (root / 'probe-down').exists() or (root / 'probe-no-marker').exists():
            sys.exit(3)
        secret = args[3]
        expected = os.environ.get('MOCK_PROBE_SECRET', 'test-secret')
        if expected and secret != expected:
            sys.exit(3)
        sys.exit(0)
    if len(args) >= 4 and args[1] == 'outbounds':
        if (root / 'probe-down').exists():
            sys.exit(3)
        secret = args[3]
        expected = os.environ.get('MOCK_PROBE_SECRET', 'test-secret')
        if expected and secret != expected:
            sys.exit(3)
        outbounds_file = root / 'outbounds.json'
        if not outbounds_file.exists():
            sys.exit(3)
        non_node = {'selector', 'urltest', 'direct', 'block', 'dns'}
        data = json.loads(outbounds_file.read_text())
        items = []
        for item in data.get('outbounds', []):
            tag = item.get('tag') or ''
            kind = str(item.get('type') or '')
            if not tag or tag.startswith('__sb_probe') or kind.lower() in non_node:
                continue
            items.append({'tag': tag, 'type': kind})
        sys.stdout.write(json.dumps({'outbounds': items}, ensure_ascii=False))
        sys.exit(0)
    if len(args) < 6 or args[1] != 'await':
        sys.exit(3)
    if (root / 'probe-down').exists():
        sys.exit(3)
    secret = args[3]
    expected = os.environ.get('MOCK_PROBE_SECRET', 'test-secret')
    if expected and secret != expected:
        sys.exit(3)
    node = unquote(args[4])
    delays_file = root / 'clash' / 'delays.json'
    mapping = json.loads(delays_file.read_text()) if delays_file.exists() else {}
    seq = mapping.get(node)
    if seq is None:
        sys.exit(3)
    calls_file = root / 'clash' / 'delay-calls.json'
    with open(root / 'clash' / 'delay-calls.lock', 'w') as lock_file:
        fcntl.flock(lock_file, fcntl.LOCK_EX)
        calls = json.loads(calls_file.read_text()) if calls_file.exists() else {}
        idx = calls.get(node, 0)
        calls[node] = idx + 3
        calls_file.write_text(json.dumps(calls))
        fcntl.flock(lock_file, fcntl.LOCK_UN)
    values = [seq[(idx + i) % len(seq)] for i in range(3)] if isinstance(seq, list) and seq else [seq, seq, seq]
    if any(value in ('drop', 'auth') for value in values):
        sys.exit(3)
    if any(value == 'slow' for value in values):
        time.sleep(2)
        values = [100 if value == 'slow' else value for value in values]
    tokens = []
    for value in values:
        if value == 'timeout':
            tokens.append('T')
        elif isinstance(value, int):
            tokens.append(str(value) if value > 0 else 'F')
        else:
            tokens.append('F')
    print(' '.join(tokens))
    sys.exit(0)
elif name == 'curl':
    args = sys.argv[1:]
    url = next((a for a in args if a.startswith('http://') or a.startswith('https://')), '')
    headers = []
    for i, arg in enumerate(args):
        if arg in ('-H', '--header') and i + 1 < len(args):
            headers.append(args[i + 1])

    def emit(body, code, elapsed='0.050'):
        if '-o' in args:
            pathlib.Path(args[args.index('-o') + 1]).write_text(body)
        elif '--output' in args:
            pathlib.Path(args[args.index('--output') + 1]).write_text(body)
        else:
            sys.stdout.write(body)
        if '-w' in args:
            sys.stdout.write('\n%d %s' % (code, elapsed))
        failed = any(a in ('-f', '--fail') for a in args)
        sys.exit(22 if failed and code >= 400 else 0)

    if url:
        parsed = urlsplit(url)
        path = unquote(parsed.path)
        if path == '/generate_204':
            if (root / 'connect-fail').exists():
                sys.exit(7)
            emit('', 204)
        if path == '/version':
            if (root / 'probe-down').exists():
                sys.exit(7)
            expected = os.environ.get('MOCK_PROBE_SECRET', 'test-secret')
            auth = next((h for h in headers if h.lower().startswith('authorization:')), '')
            if expected and auth != f'Authorization: Bearer {expected}':
                emit('{"message":"Unauthorized"}', 401)
            emit('{"version":"sing-box 1.14.10","meta":true}', 200)
        if path == '/proxies':
            data = (root / 'clash' / 'proxies.json').read_text()
            emit(data, 200)
        group_probe = False
        delay_node = None
        if path.startswith('/proxies/') and path.endswith('/delay'):
            delay_node = path[len('/proxies/'):-len('/delay')]
        elif path.startswith('/group/') and path.endswith('/delay'):
            group = path[len('/group/'):-len('/delay')]
            if group.startswith('__sb_probe__'):
                delay_node = group[len('__sb_probe__'):]
                group_probe = True
        if delay_node is not None:
            if (root / 'probe-down').exists():
                sys.exit(7)
            node = delay_node
            delays_file = root / 'clash' / 'delays.json'
            mapping = json.loads(delays_file.read_text()) if delays_file.exists() else {}
            seq = mapping.get(node)
            calls_file = root / 'clash' / 'delay-calls.json'
            with open(root / 'clash' / 'delay-calls.lock', 'w') as lock_file:
                fcntl.flock(lock_file, fcntl.LOCK_EX)
                calls = json.loads(calls_file.read_text()) if calls_file.exists() else {}
                idx = calls.get(node, 0)
                calls[node] = idx + 1
                calls_file.write_text(json.dumps(calls))
                fcntl.flock(lock_file, fcntl.LOCK_UN)
            if seq is None:
                body, code, elapsed = '{"message":"Resource not found"}', 404, '0.07'
            else:
                value = seq[idx % len(seq)] if isinstance(seq, list) and seq else seq
                if value == 'drop':
                    sys.exit(7)
                if value == 'auth':
                    body, code, elapsed = '{"message":"Unauthorized"}', 401, '0.04'
                elif value == 'slow':
                    time.sleep(2)
                    value = 100
                    payload = {node: value} if group_probe else {'delay': value}
                    body, code, elapsed = json.dumps(payload, separators=(',', ':')), 200, '0.100'
                elif isinstance(value, int):
                    payload = {node: value} if group_probe else {'delay': value}
                    body, code, elapsed = json.dumps(payload, separators=(',', ':')), 200, f'{max(0.03, value / 1000):.3f}'
                elif value == 'timeout':
                    timeout = 2.0
                    for i, item in enumerate(args):
                        if item == '--data-urlencode' and i + 1 < len(args) and args[i + 1].startswith('timeout='):
                            try:
                                timeout = int(args[i + 1].split('=', 1)[1]) / 1000
                            except ValueError:
                                pass
                    body, code, elapsed = '{"message":"An error occurred in the delay test"}', 504, f'{timeout:.3f}'
                else:
                    body, code, elapsed = '{"message":"An error occurred in the delay test"}', 503, '0.07'
            emit(body, code, elapsed)
    if (root / 'curl-fail').exists():
        sys.exit(22)
    if (root / 'slow-download').exists():
        time.sleep(1.5)
    dump_header = None
    if '--dump-header' in args:
        dump_header = args[args.index('--dump-header') + 1]
    elif '-D' in args:
        dump_header = args[args.index('-D') + 1]
    if dump_header:
        headers_file = root / 'headers.txt'
        if headers_file.exists():
            header_text = headers_file.read_text()
            if dump_header == '-':
                sys.stdout.write(header_text)
            else:
                pathlib.Path(dump_header).write_text(header_text)
    out = args[args.index('--output') + 1] if '--output' in args else args[args.index('-o') + 1]
    shutil.copyfile(root / 'download.json', out)
elif name == 'pidof':
    pass
else:
    sys.exit(1)
