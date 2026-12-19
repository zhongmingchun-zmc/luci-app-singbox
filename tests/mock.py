#!/usr/bin/env python3
"""Small host substitutes for OpenWrt commands in control flow tests."""
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys

name = pathlib.Path(sys.argv[0]).name
root = pathlib.Path(os.environ['MOCK_ROOT'])
db = root / 'uci.json'

def load():
    return json.loads(db.read_text())

def save(value):
    db.write_text(json.dumps(value))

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
    pid = (root / 'pid').read_text().strip() if (root / 'pid').exists() else ''
    print(json.dumps({'singbox': {'instances': {'main': {'pid': int(pid)}}}} if pid else {'singbox': {'instances': {}}}))
elif name == 'sing-box':
    if sys.argv[1] == 'version':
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
            sys.exit(1)
        if (root / 'delay-next-start').exists():
            (root / 'delay-next-start').unlink()
            code = 'import pathlib,time; time.sleep(1); pathlib.Path(%r).write_text("4242")' % str(root / 'pid')
            subprocess.Popen([sys.executable, '-c', code], start_new_session=True)
        else:
            (root / 'pid').write_text('4242')
    elif action == 'stop':
        (root / 'pid').unlink(missing_ok=True)
    elif action == 'enable':
        (root / 'enabled').touch()
    elif action == 'disable':
        (root / 'enabled').unlink(missing_ok=True)
    else:
        sys.exit(1)
elif name == 'curl':
    if (root / 'curl-fail').exists():
        sys.exit(22)
    out = sys.argv[sys.argv.index('--output') + 1]
    shutil.copyfile(root / 'download.json', out)
elif name == 'pidof':
    pass
else:
    sys.exit(1)
