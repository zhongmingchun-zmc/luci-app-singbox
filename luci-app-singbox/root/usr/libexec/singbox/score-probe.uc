'use strict';
import { readfile, writefile } from 'fs';

const source = ARGV[0];
const destination = ARGV[1];
const secret = ARGV[2];
const listen = ARGV[3] || '127.0.0.1:0';
const scoreURL = ARGV[4] || '';
const probePort = int(ARGV[5] || '19090');
const DEFAULT_SCORE_URL = 'http://www.gstatic.com/generate_204';
const testURL = (substr(scoreURL, 0, 7) == 'http://' || substr(scoreURL, 0, 8) == 'https://')
	? scoreURL
	: DEFAULT_SCORE_URL;

if (!source || !destination || !secret || probePort < 1) {
	warn('usage: score-probe.uc <source> <destination> <secret> <listen> <score_url> <probe_port>\n');
	exit(1);
}

let config;
try {
	config = json(readfile(source));
}
catch (e) {
	warn('failed to read config: ', e, '\n');
	exit(1);
}

if (type(config) != 'object') {
	warn('invalid config\n');
	exit(1);
}

function list(value) {
	return type(value) == 'array' ? value : [];
}

const original = list(config.outbounds);
const endpoints = list(config.endpoints);
const outbounds = [];
const probeEndpoints = [];
const tags = {};
const nonNode = {
	selector: true,
	urltest: true,
	direct: true,
	block: true,
	dns: true
};

for (let i = 0; i < length(original); i++) {
	const item = original[i];
	if (type(item) == 'object' && item.tag != null)
		tags[item.tag] = true;
}
for (let i = 0; i < length(endpoints); i++) {
	const item = endpoints[i];
	if (type(item) == 'object' && item.tag != null)
		tags[item.tag] = true;
	probeEndpoints[length(probeEndpoints)] = item;
}

for (let i = 0; i < length(original); i++) {
	const item = original[i];
	if (type(item) != 'object')
		continue;
	if (item.type == 'urltest') {
		const members = list(item.outbounds);
		const converted = {
			type: 'selector',
			tag: item.tag,
			outbounds: members
		};
		const preferred = item.default || (length(members) ? members[0] : null);
		if (preferred)
			converted.default = preferred;
		outbounds[length(outbounds)] = converted;
	}
	else {
		outbounds[length(outbounds)] = item;
	}
}

function pct_encode(s) {
	const hex = '0123456789ABCDEF';
	let out = '';
	for (let i = 0; i < length(s); i++) {
		const b = ord(substr(s, i, 1));
		const hi = (b - (b % 16)) / 16;
		out += '%' + substr(hex, hi, 1) + substr(hex, b % 16, 1);
	}
	return out;
}

function addProbeOutbound(tag, item, isEndpoint) {
	const encoded = pct_encode(tag);
	for (let slot = 1; slot <= 3; slot++) {
		const cloneTag = '__sb_probe_leaf__' + encoded + '__' + slot;
		const clone = json(sprintf('%J', item));
		clone.tag = cloneTag;
		if (isEndpoint)
			probeEndpoints[length(probeEndpoints)] = clone;
		else
			outbounds[length(outbounds)] = clone;
		outbounds[length(outbounds)] = {
			type: 'urltest',
			tag: '__sb_probe__' + encoded + '__' + slot,
			outbounds: [ cloneTag ],
			url: testURL,
			tolerance: 65535
		};
	}
}

for (let i = 0; i < length(original); i++) {
	const item = original[i];
	if (type(item) != 'object' || !item.tag || !item.type || nonNode[item.type])
		continue;
	if (!item.server || !item.server_port)
		continue;
	addProbeOutbound(item.tag, item, false);
}

for (let i = 0; i < length(endpoints); i++) {
	const item = endpoints[i];
	if (type(item) != 'object' || !item.tag || !item.type || nonNode[item.type])
		continue;
	addProbeOutbound(item.tag, item, true);
}

outbounds[length(outbounds)] = {
	type: 'direct',
	tag: '__sb_probe_leaf__ready'
};
outbounds[length(outbounds)] = {
	type: 'selector',
	tag: '__sb_probe__ready',
	outbounds: [ '__sb_probe_leaf__ready' ],
	default: '__sb_probe_leaf__ready'
};

const route = {};
const sourceRoute = type(config.route) == 'object' ? config.route : {};
let resolverTag = null;
if (type(sourceRoute.default_domain_resolver) == 'string')
	resolverTag = sourceRoute.default_domain_resolver;
else if (type(sourceRoute.default_domain_resolver) == 'object')
	resolverTag = sourceRoute.default_domain_resolver.server;

let probeDns = null;
if (type(config.dns) == 'object') {
	const servers = [];
	const serverTags = {};
	const sourceServers = list(config.dns.servers);
	for (let i = 0; i < length(sourceServers); i++) {
		const server = sourceServers[i];
		if (type(server) != 'object' || !server.tag || server.type == 'fakeip')
			continue;
		servers[length(servers)] = server;
		serverTags[server.tag] = true;
	}
	if (!length(servers)) {
		const local = { tag: 'dns-local', type: 'local' };
		servers[length(servers)] = local;
		serverTags[local.tag] = true;
	}
	let finalTag = null;
	if (resolverTag && serverTags[resolverTag])
		finalTag = resolverTag;
	else if (config.dns.final && serverTags[config.dns.final])
		finalTag = config.dns.final;
	else
		finalTag = servers[0].tag;
	probeDns = {
		servers: servers,
		final: finalTag
	};
}

const routeKeys = [
	'final',
	'auto_detect_interface',
	'override_android_vpn',
	'default_interface',
	'default_mark',
	'default_network_strategy',
	'default_network_type',
	'default_fallback_network_type',
	'default_fallback_delay'
];
for (let i = 0; i < length(routeKeys); i++) {
	const key = routeKeys[i];
	if (key == 'final') {
		if (sourceRoute.final != null && tags[sourceRoute.final])
			route.final = sourceRoute.final;
	}
	else if (sourceRoute[key] != null) {
		route[key] = sourceRoute[key];
	}
}
if (sourceRoute.default_domain_resolver != null) {
	const candidate = sourceRoute.default_domain_resolver;
	const candidateTag = type(candidate) == 'string' ? candidate : candidate.server;
	let valid = false;
	if (probeDns != null) {
		for (let i = 0; i < length(probeDns.servers); i++) {
			if (probeDns.servers[i].tag == candidateTag)
				valid = true;
		}
	}
	if (valid)
		route.default_domain_resolver = candidate;
	else if (probeDns != null)
		route.default_domain_resolver = probeDns.final;
}

if (route.default_mark == null) {
	const inbounds = list(config.inbounds);
	for (let i = 0; i < length(inbounds); i++) {
		const inbound = inbounds[i];
		if (type(inbound) != 'object' || inbound.type != 'tun' || !inbound.auto_redirect)
			continue;
		route.default_mark = inbound.auto_redirect_output_mark != null
			? inbound.auto_redirect_output_mark
			: '0x2024';
		break;
	}
}

let listenHost = '127.0.0.1';
let listenColon = 0;
while (listenColon < length(listen) && substr(listen, listenColon, 1) != ':')
	listenColon++;
if (listenColon > 0)
	listenHost = substr(listen, 0, listenColon);

const probe = {
	log: {
		level: 'warn',
		timestamp: false
	},
	services: [
		{
			type: 'api',
			tag: 'score-api',
			listen: listenHost,
			listen_port: probePort,
			secret: secret,
			access_control_allow_origin: [ '*' ]
		}
	],
	outbounds: outbounds,
	route: route
};
if (probeDns != null)
	probe.dns = probeDns;
if (length(probeEndpoints))
	probe.endpoints = probeEndpoints;

if (writefile(destination, sprintf('%J', probe) + '\n') == null) {
	warn('failed to write probe config\n');
	exit(1);
}
