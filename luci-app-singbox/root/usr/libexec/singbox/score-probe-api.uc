'use strict';
import { popen, readfile, unlink, writefile } from 'fs';

function sq(s) {
	s = "" + s;
	let out = "'";
	for (let i = 0; i < length(s); i++) {
		let c = substr(s, i, 1);
		if (c == "'")
			out += "'\\''";
		else
			out += c;
	}
	return out + "'";
}

function self_pid() {
	let stat = readfile('/proc/self/stat');
	if (stat == null)
		return 0;
	let i = 0;
	while (i < length(stat) && substr(stat, i, 1) != ' ')
		i++;
	return int(substr(stat, 0, i));
}

function contains(hay, needle) {
	let hl = length(hay), nl = length(needle);
	if (!nl)
		return true;
	for (let i = 0; i + nl <= hl; i++) {
		if (substr(hay, i, nl) == needle)
			return true;
	}
	return false;
}

function uvarint(s, pos) {
	let val = 0, shift = 0;
	while (pos < length(s)) {
		let b = ord(substr(s, pos, 1));
		pos++;
		val += (b % 128) * (2 ** shift);
		if (b < 128)
			return [ val, pos ];
		shift += 7;
		if (shift > 63)
			break;
	}
	return null;
}

function enc_varint(n) {
	let out = '';
	while (n >= 128) {
		out += sprintf('%c', (n % 128) + 128);
		n = (n - (n % 128)) / 128;
	}
	return out + sprintf('%c', n);
}

function enc_u32(n) {
	let b1 = (n - (n % 16777216)) / 16777216;
	n -= b1 * 16777216;
	let b2 = (n - (n % 65536)) / 65536;
	n -= b2 * 65536;
	let b3 = (n - (n % 256)) / 256;
	let b4 = n - b3 * 256;
	return sprintf('%c%c%c%c', b1, b2, b3, b4);
}

function parse_item(s) {
	let item = { tag: '', type: '', time: 0, delay: 0 };
	let pos = 0;
	while (pos < length(s)) {
		let kv = uvarint(s, pos);
		if (kv == null)
			break;
		let key = kv[0], p = kv[1], wire = key % 8, field = (key - wire) / 8;
		if (wire == 2) {
			let lv = uvarint(s, p);
			if (lv == null)
				break;
			let len = lv[0];
			p = lv[1];
			if (field == 1)
				item.tag = substr(s, p, len);
			else if (field == 2)
				item.type = substr(s, p, len);
			p += len;
		} else if (wire == 0) {
			let vv = uvarint(s, p);
			if (vv == null)
				break;
			p = vv[1];
			if (field == 3)
				item.time = vv[0];
			else if (field == 4)
				item.delay = vv[0];
		} else if (wire == 1) {
			p += 8;
		} else if (wire == 5) {
			p += 4;
		} else {
			break;
		}
		pos = p;
	}
	return item;
}

function scan_group(s, wanted) {
	let pos = 0;
	let tag = null;
	let item = null;
	while (pos < length(s)) {
		let kv = uvarint(s, pos);
		if (kv == null)
			break;
		let key = kv[0], p = kv[1], wire = key % 8, field = (key - wire) / 8;
		if (wire == 2) {
			let lv = uvarint(s, p);
			if (lv == null)
				break;
			let len = lv[0];
			p = lv[1];
			if (field == 1) {
				tag = substr(s, p, len);
				if (!wanted[tag])
					return null;
			} else if (field == 6 && tag != null) {
				if (item == null)
					item = parse_item(substr(s, p, len));
				if (item != null)
					return { tag: tag, item: item };
			}
			p += len;
		} else if (wire == 0) {
			let vv = uvarint(s, p);
			if (vv == null)
				break;
			p = vv[1];
		} else if (wire == 1) {
			p += 8;
		} else if (wire == 5) {
			p += 4;
		} else {
			break;
		}
		pos = p;
	}
	if (tag != null && wanted[tag])
		return { tag: tag, item: item };
	return null;
}

function scan_groups(s, wanted, out) {
	let pos = 0;
	while (pos < length(s)) {
		let kv = uvarint(s, pos);
		if (kv == null)
			break;
		let key = kv[0], p = kv[1], wire = key % 8, field = (key - wire) / 8;
		if (wire == 2) {
			let lv = uvarint(s, p);
			if (lv == null)
				break;
			let len = lv[0];
			p = lv[1];
			if (field == 1) {
				let group = scan_group(substr(s, p, len), wanted);
				if (group != null && out[group.tag] == null)
					out[group.tag] = group;
			}
			p += len;
		} else if (wire == 0) {
			let vv = uvarint(s, p);
			if (vv == null)
				break;
			p = vv[1];
		} else if (wire == 1) {
			p += 8;
		} else if (wire == 5) {
			p += 4;
		} else {
			break;
		}
		pos = p;
	}
}

function read_exact(handle, size) {
	let out = '';
	while (length(out) < size) {
		let chunk = handle.read(size - length(out));
		if (chunk == null || !length(chunk))
			break;
		out += chunk;
	}
	return length(out) == size ? out : null;
}

function read_frame(handle) {
	while (true) {
		let header = read_exact(handle, 5);
		if (header == null)
			return null;
		let flag = ord(substr(header, 0, 1));
		let len = ord(substr(header, 1, 1)) * 16777216 +
			ord(substr(header, 2, 1)) * 65536 +
			ord(substr(header, 3, 1)) * 256 +
			ord(substr(header, 4, 1));
		let payload = read_exact(handle, len);
		if (payload == null)
			return null;
		if (flag == 0)
			return payload;
	}
}

function close_stream(handle, pid) {
	if (pid > 0) {
		let killer = popen('kill -TERM ' + pid, 'r');
		if (killer != null) {
			while (true) {
				let chunk = killer.read(64);
				if (chunk == null || !length(chunk))
					break;
			}
			killer.close();
		}
	}
	if (handle != null)
		handle.close();
}

function trigger_one(apiURL, secret, tag, bodyFile, auth) {
	let msg = sprintf('%c', 10) + enc_varint(length(tag)) + tag;
	let frame = sprintf('%c', 0) + enc_u32(length(msg)) + msg;
	if (writefile(bodyFile, frame) == null)
		return false;
	let cmd = 'curl -sS --http1.1 --max-time 2 -H ' + sq('Content-Type: application/grpc-web+proto') +
		' -H ' + sq('X-Grpc-Web: 1') + auth +
		' --data-binary ' + sq('@' + bodyFile) + ' ' +
		sq(apiURL + '/daemon.StartedService/URLTest') + ' 2>/dev/null';
	let proc = popen(cmd, 'r');
	if (proc == null)
		return false;
	let out = '';
	while (true) {
		let chunk = proc.read(4096);
		if (chunk == null || !length(chunk))
			break;
		out += chunk;
	}
	let rc = proc.close();
	return rc == 0 && contains(out, 'grpc-status: 0');
}

function parse_outbound_list(s) {
	let out = [];
	let nonNode = {
		selector: true,
		urltest: true,
		direct: true,
		block: true,
		dns: true
	};
	let pos = 0;
	while (pos < length(s)) {
		let kv = uvarint(s, pos);
		if (kv == null)
			break;
		let key = kv[0], p = kv[1], wire = key % 8, field = (key - wire) / 8;
		if (wire == 2) {
			let lv = uvarint(s, p);
			if (lv == null)
				break;
			let len = lv[0];
			p = lv[1];
			if (field == 1) {
				let item = parse_item(substr(s, p, len));
				if (item.tag && substr(item.tag, 0, 10) != '__sb_probe' && !nonNode[item.type])
					out[length(out)] = { tag: item.tag, type: item.type };
			}
			p += len;
		} else if (wire == 0) {
			let vv = uvarint(s, p);
			if (vv == null)
				break;
			p = vv[1];
		} else if (wire == 1) {
			p += 8;
		} else if (wire == 5) {
			p += 4;
		} else {
			break;
		}
		pos = p;
	}
	return out;
}

if (ARGV[0] == 'outbounds') {
	const apiURL = ARGV[1] || '';
	const secret = ARGV[2] || '';
	if (!apiURL) {
		warn('invalid arguments\n');
		exit(3);
	}
	const base = '/tmp/sb-score-outbounds-' + self_pid() + '-' + time();
	const pidfile = base + '.pid';
	const bodyfile = base + '.body';
	let auth = '';
	if (secret)
		auth = ' -H ' + sq('Authorization: Bearer ' + secret);
	writefile(bodyfile, '\u0000\u0000\u0000\u0000\u0000');
	const streamCmd = 'echo $$ > ' + sq(pidfile) + '; exec curl -sS --http1.1 -N --max-time 2' +
		' -H ' + sq('Content-Type: application/grpc-web+proto') + ' -H ' + sq('X-Grpc-Web: 1') + auth +
		' --data-binary ' + sq('@' + bodyfile) + ' ' +
		sq(apiURL + '/daemon.StartedService/SubscribeOutbounds') + ' 2>/dev/null';
	let stream = popen(streamCmd, 'r');
	if (stream == null) {
		unlink(pidfile);
		unlink(bodyfile);
		exit(3);
	}
	let frame = read_frame(stream);
	let pidText = readfile(pidfile);
	let curlPid = pidText != null ? int(pidText) : 0;
	close_stream(stream, curlPid);
	unlink(pidfile);
	unlink(bodyfile);
	if (frame == null)
		exit(3);
	print(sprintf('%J', { outbounds: parse_outbound_list(frame) }), '\n');
	exit(0);
}

if (ARGV[0] == 'ready') {
	const apiURL = ARGV[1] || '';
	const secret = ARGV[2] || '';
	if (!apiURL)
		exit(3);
	const base = '/tmp/sb-score-ready-' + self_pid() + '-' + time();
	const pidfile = base + '.pid';
	const bodyfile = base + '.body';
	let auth = '';
	if (secret)
		auth = ' -H ' + sq('Authorization: Bearer ' + secret);
	writefile(bodyfile, '\u0000\u0000\u0000\u0000\u0000');
	const streamCmd = 'echo $$ > ' + sq(pidfile) + '; exec curl -sS --http1.1 -N --max-time 2' +
		' -H ' + sq('Content-Type: application/grpc-web+proto') + ' -H ' + sq('X-Grpc-Web: 1') + auth +
		' --data-binary ' + sq('@' + bodyfile) + ' ' +
		sq(apiURL + '/daemon.StartedService/SubscribeOutbounds') + ' 2>/dev/null';
	let stream = popen(streamCmd, 'r');
	if (stream == null) {
		unlink(pidfile);
		unlink(bodyfile);
		exit(3);
	}
	let frame = read_frame(stream);
	let pidText = readfile(pidfile);
	let curlPid = pidText != null ? int(pidText) : 0;
	close_stream(stream, curlPid);
	unlink(pidfile);
	unlink(bodyfile);
	if (frame == null || (!contains(frame, '__sb_probe__ready') && !contains(frame, '__sb_probe_leaf__ready')))
		exit(3);
	exit(0);
}

if (ARGV[0] != 'await') {
	warn('usage: score-probe-api.uc <outbounds|ready|await> ...\n');
	exit(3);
}

const apiURL = ARGV[1] || '';
const secret = ARGV[2] || '';
const probeKey = ARGV[3] || '';
const timeoutMS = int(ARGV[4] || '2000');

if (!apiURL || !probeKey || timeoutMS < 1) {
	warn('invalid arguments\n');
	exit(3);
}

const base = '/tmp/sb-score-api-' + self_pid() + '-' + time();
const pidfile = base + '.pid';
const bodyfile = base + '.body';
const triggerfile = base + '.trigger';
let cleaned = false;
function cleanup() {
	if (cleaned)
		return;
	cleaned = true;
	unlink(pidfile);
	unlink(bodyfile);
	unlink(triggerfile);
}

const tags = [
	'__sb_probe__' + probeKey + '__1',
	'__sb_probe__' + probeKey + '__2',
	'__sb_probe__' + probeKey + '__3'
];
const wanted = {};
for (let i = 0; i < 3; i++)
	wanted[tags[i]] = true;

let auth = '';
if (secret)
	auth = ' -H ' + sq('Authorization: Bearer ' + secret);
writefile(bodyfile, '\u0000\u0000\u0000\u0000\u0000');
const maxTime = sprintf('%.3f', (timeoutMS + 500) / 1000.0);
const streamCmd = 'echo $$ > ' + sq(pidfile) + '; exec curl -sS --http1.1 -N --max-time ' + maxTime +
	' -H ' + sq('Content-Type: application/grpc-web+proto') + ' -H ' + sq('X-Grpc-Web: 1') + auth +
	' --data-binary ' + sq('@' + bodyfile) + ' ' +
	sq(apiURL + '/daemon.StartedService/SubscribeGroups') + ' 2>/dev/null';
let stream = popen(streamCmd, 'r');
if (stream == null) {
	cleanup();
	exit(3);
}

let initialFrame = read_frame(stream);
let pidText = readfile(pidfile);
let curlPid = pidText != null ? int(pidText) : 0;
unlink(pidfile);
unlink(bodyfile);
if (initialFrame == null) {
	close_stream(stream, curlPid);
	cleanup();
	exit(3);
}

let initialFound = {};
scan_groups(initialFrame, wanted, initialFound);
let initTime = [], initDelay = [];
for (let i = 0; i < 3; i++) {
	if (initialFound[tags[i]] == null || initialFound[tags[i]].item == null) {
		close_stream(stream, curlPid);
		cleanup();
		exit(3);
	}
	initTime[i] = initialFound[tags[i]].item.time;
	initDelay[i] = initialFound[tags[i]].item.delay;
}

for (let i = 0; i < 3; i++) {
	if (!trigger_one(apiURL, secret, tags[i], triggerfile, auth)) {
		close_stream(stream, curlPid);
		cleanup();
		exit(3);
	}
}

let result = [ null, null, null ];
let remaining = 3;
while (remaining > 0) {
	let frame = read_frame(stream);
	if (frame == null)
		break;
	let found = {};
	scan_groups(frame, wanted, found);
	for (let i = 0; i < 3; i++) {
		if (result[i] != null)
			continue;
		let group = found[tags[i]];
		if (group == null || group.item == null)
			continue;
		let item = group.item;
		if (item.time == initTime[i] && item.delay == initDelay[i])
			continue;
		result[i] = item.delay > 0 ? item.delay : 'F';
		remaining--;
	}
}

close_stream(stream, curlPid);
cleanup();
for (let i = 0; i < 3; i++) {
	let token = result[i] == null ? 'T' : ('' + result[i]);
	if (i)
		print(' ');
	print(token);
}
print('\n');
exit(0);
