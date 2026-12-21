/**
 * RFST-026 - SDNext as a first-class image-generation source.
 *
 * SDNext speaks the same /sdapi/v1 API as AUTOMATIC1111, and
 * upstream reaches it via the legacy browser source `vlad`.
 * This suite proves the fork's own named source: the
 * sdnext-source core (config-only endpoint resolution, source
 * canonicalization incl. the `vlad` alias, registry entry +
 * router integration with ComfyUI intact), the browser wiring
 * (static pins, RFST-013 pattern), and the REAL server router's
 * /sdnext/* routes against a local mock SDNext over real HTTP
 * (node-fetch is NOT mocked; only secrets.js is, as in
 * tests/stable-diffusion.test.js).
 */
import { afterAll, beforeAll, describe, expect, jest, test } from '@jest/globals';
import fs from 'node:fs';
import http from 'node:http';
import zlib from 'node:zlib';

jest.unstable_mockModule('../src/endpoints/secrets.js', () => ({ readSecret: jest.fn(), SECRET_KEYS: {} }));
// Upstream 1.20.x: src/endpoints/stable-diffusion.js imports src/nanogpt-host.js, which calls getConfigValue at module load and process.exit(1)s with no config path set in tests. Mock it exactly as upstream's own tests/stable-diffusion.test.js does. Any suite importing the real stable-diffusion router MUST carry both this mock and the secrets.js mock. See campaign/STATE.md upstream-sync notes.
jest.unstable_mockModule('../src/nanogpt-host.js', () => ({ NANOGPT_HOST: 'https://nano-gpt.com' }));

import {
    SD_API_PATHS, canonicalImageSource, getImageSource, validateSdNextEndpoint,
    resolveSdNextEndpoint, resolveDefaultImageSource, SDNEXT_REGISTRY_ENTRY,
    validateSdNextEntry, registryWithSdNext, normalizeSdModels, buildTxt2ImgPayload, summarizeTxt2ImgResponse,
} from '../src/media/sdnext-source-core.js';
import { DEFAULT_IMAGE_REGISTRY, validateRegistry } from '../src/media/image-registry-core.js';
import { routeRequest } from '../src/media/image-workflow-router-core.js';

const clientSource = fs.readFileSync(new URL('../public/scripts/extensions/stable-diffusion/index.js', import.meta.url), 'utf8');
const settingsHtml = fs.readFileSync(new URL('../public/scripts/extensions/stable-diffusion/settings.html', import.meta.url), 'utf8');
const serverSource = fs.readFileSync(new URL('../src/endpoints/stable-diffusion.js', import.meta.url), 'utf8');
const configYaml = fs.readFileSync(new URL('../default/config.yaml', import.meta.url), 'utf8');

function makeTinyPng() {
    const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); return c >>> 0; });
    const crc32 = (buf) => { let crc = 0xFFFFFFFF; for (const b of buf) crc = crcTable[(crc ^ b) & 0xFF] ^ (crc >>> 8); return (crc ^ 0xFFFFFFFF) >>> 0; };
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body)); return Buffer.concat([len, body, crc]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 6;
    const idat = zlib.deflateSync(Buffer.from([0, 255, 0, 0, 255]));
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}
const FAKE_PNG_B64 = makeTinyPng().toString('base64');

describe('source identity: sdnext is its own source, vlad stays an alias', () => {
    test('canonical mapping distinguishes sdnext, comfyui and auto', () => {
        expect(canonicalImageSource('sdnext')).toBe('sdnext');
        expect(canonicalImageSource('vlad')).toBe('sdnext');
        expect(canonicalImageSource('comfy')).toBe('comfyui');
        expect(canonicalImageSource('comfyui')).toBe('comfyui');
        expect(canonicalImageSource('auto')).toBe('auto');
        expect(canonicalImageSource('nope')).toBeNull();
        expect(getImageSource('sdnext').serverPrefix).toBe('/sdnext');
        expect(getImageSource('comfyui').serverPrefix).toBe('/comfy');
    });
    test('sd api paths are the shared sdapi-v1 contract', () => {
        expect(SD_API_PATHS.txt2img).toBe('/sdapi/v1/txt2img');
        expect(SD_API_PATHS.models).toBe('/sdapi/v1/sd-models');
    });
});

describe('endpoint resolution: config only, never hardcoded', () => {
    test('precedence explicit > env > config > local default', () => {
        const config = { imageGeneration: { sdnext: { url: 'http://cfg-host:7860' } } };
        expect(resolveSdNextEndpoint({ explicit: 'http://exp-host:7861/', env: { SDNEXT_URL: 'http://env-host:7860' }, config })).toEqual({ url: 'http://exp-host:7861', via: 'explicit', valid: true, error: null });
        expect(resolveSdNextEndpoint({ env: { SDNEXT_URL: 'http://env-host:7860' }, config }).via).toBe('env');
        expect(resolveSdNextEndpoint({ config }).url).toBe('http://cfg-host:7860');
        const fallback = resolveSdNextEndpoint({});
        expect(fallback.via).toBe('default');
        expect(fallback.url).toMatch(/^http:\/\/localhost:/);
    });
    test('invalid and credentialed endpoints are rejected honestly', () => {
        expect(validateSdNextEndpoint('ftp://x').error).toBe('unsupported_protocol');
        expect(validateSdNextEndpoint('http://user:pass@host:7860').error).toBe('embedded_credentials');
        expect(resolveSdNextEndpoint({ explicit: '::bad::' }).valid).toBe(false);
    });
    test('shipped config.yaml carries the sdnext section with no address literal', () => {
        expect(configYaml).toContain('defaultSource: sdnext');
        const section = configYaml.slice(configYaml.indexOf('imageGeneration:'));
        expect(section).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
    });
});

describe('default source selection', () => {
    test('house default is sdnext; comfyui stays selectable via config or explicit', () => {
        expect(resolveDefaultImageSource({})).toEqual({ source: 'sdnext', via: 'house-default' });
        expect(resolveDefaultImageSource({ config: { imageGeneration: { defaultSource: 'comfyui' } } }).source).toBe('comfyui');
        expect(resolveDefaultImageSource({ explicit: 'comfy' }).source).toBe('comfyui');
        expect(resolveDefaultImageSource({ explicit: 'vlad' }).source).toBe('sdnext');
    });
});

describe('registry + router integration (ComfyUI road intact)', () => {
    test('the sdnext entry validates and the shipped registry is unchanged', () => {
        expect(validateSdNextEntry().valid).toBe(true);
        expect(DEFAULT_IMAGE_REGISTRY.length).toBe(28);
        const augmented = registryWithSdNext(DEFAULT_IMAGE_REGISTRY);
        expect(augmented.length).toBe(29);
        expect(validateRegistry(augmented).valid).toBe(true);
        expect(DEFAULT_IMAGE_REGISTRY.length).toBe(28);
        expect(registryWithSdNext(augmented).length).toBe(29);
    });
    test('with sdnext in the registry, automatic routing picks sdnext; override still reaches comfy workflows', () => {
        const entries = registryWithSdNext(DEFAULT_IMAGE_REGISTRY);
        const auto = routeRequest(entries, { prompt: 'a portrait of the captain, close-up face' });
        expect(auto.entry.id).toBe('sdnext-default-txt2img');
        const override = routeRequest(entries, { prompt: 'a portrait', overrideId: 'bundled-default-txt2img' });
        expect(override.via).toBe('manual-override');
        expect(override.entry.id).toBe('bundled-default-txt2img');
        const plain = routeRequest(DEFAULT_IMAGE_REGISTRY, { prompt: 'a portrait of the captain, close-up face' });
        expect(plain.entry.id).toBe('bundled-default-txt2img');
    });
});

describe('payload + model normalization', () => {
    test('txt2img payload carries generation fields and never url/auth', () => {
        const payload = buildTxt2ImgPayload({ prompt: 'a cat', url: 'http://x', auth: 'a:b', model: 'm.safetensors', steps: 4, width: 256, height: 256 });
        expect(payload.prompt).toBe('a cat');
        expect(payload.override_settings).toEqual({ sd_model_checkpoint: 'm.safetensors' });
        expect(payload).not.toHaveProperty('url');
        expect(payload).not.toHaveProperty('auth');
        expect(summarizeTxt2ImgResponse({ images: [FAKE_PNG_B64] })).toEqual({ ok: true, imageCount: 1, format: 'png' });
        expect(normalizeSdModels([{ title: 'A' }, { model_name: 'B' }, {}])).toEqual([{ value: 'A', text: 'A' }, { value: 'B', text: 'B' }]);
    });
});

describe('browser + server wiring (static pins)', () => {
    test('browser has sdnext as its own source, distinct from vlad', () => {
        expect(clientSource).toContain("sdnext: 'sdnext'");
        expect(clientSource).toContain('sdnext_url');
        expect(clientSource).toContain("/api/sd/sdnext/ping");
        expect(settingsHtml).toContain('<option value="sdnext">SDNext</option>');
        expect(settingsHtml).toContain('<option value="vlad">');
        expect(settingsHtml).toContain('data-sd-source="sdnext"');
        expect(serverSource).toContain("router.use('/sdnext', sdnext)");
        expect(serverSource).toContain("router.use('/comfy', comfy)");
    });
});

describe('server /sdnext routes against a mock SDNext (real HTTP)', () => {
    let mock; let mockUrl; let stServer; let stBase; const seen = [];
    beforeAll(async () => {
        mock = http.createServer((req, res) => {
            let body = ''; req.on('data', (c) => body += c); req.on('end', () => {
                seen.push({ method: req.method, url: req.url, body });
                res.setHeader('Content-Type', 'application/json');
                if (req.url === '/sdapi/v1/sd-models') return res.end(JSON.stringify([{ title: 'fake-model.safetensors', model_name: 'fake-model' }]));
                if (req.url === '/sdapi/v1/samplers') return res.end(JSON.stringify([{ name: 'Euler a' }, { name: 'DPM++ 2M' }]));
                if (req.url === '/sdapi/v1/txt2img' && req.method === 'POST') return res.end(JSON.stringify({ images: [FAKE_PNG_B64], parameters: {}, info: '{}' }));
                res.statusCode = 404; return res.end('{}');
            });
        });
        await new Promise((r) => mock.listen(0, '127.0.0.1', r));
        mockUrl = `http://127.0.0.1:${mock.address().port}`;
        const { default: express } = await import('express');
        const { router } = await import('../src/endpoints/stable-diffusion.js');
        const app = express(); app.use(express.json()); app.use(router);
        stServer = app.listen(0, '127.0.0.1');
        await new Promise((r) => stServer.once('listening', r));
        stBase = `http://127.0.0.1:${stServer.address().port}`;
    });
    afterAll(async () => { await new Promise((r) => stServer.close(r)); await new Promise((r) => mock.close(r)); });
    test('ping + models + samplers proxy the sdapi contract', async () => {
        const ping = await fetch(`${stBase}/sdnext/ping`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: mockUrl }) });
        expect(ping.status).toBe(200);
        const models = await (await fetch(`${stBase}/sdnext/models`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: mockUrl }) })).json();
        expect(models).toEqual([{ value: 'fake-model.safetensors', text: 'fake-model.safetensors' }]);
        const samplers = await (await fetch(`${stBase}/sdnext/samplers`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: mockUrl }) })).json();
        expect(samplers).toEqual(['Euler a', 'DPM++ 2M']);
    });
    test('generate posts a clean txt2img payload and returns the image', async () => {
        const res = await fetch(`${stBase}/sdnext/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: mockUrl, auth: 'u:p', prompt: 'a red lighthouse', steps: 4, width: 256, height: 256, model: 'fake-model.safetensors' }) });
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.images).toEqual([FAKE_PNG_B64]);
        const sent = JSON.parse(seen.find((r) => r.url === '/sdapi/v1/txt2img').body);
        expect(sent.prompt).toBe('a red lighthouse');
        expect(sent).not.toHaveProperty('url');
        expect(sent).not.toHaveProperty('auth');
        expect(sent.override_settings).toEqual({ sd_model_checkpoint: 'fake-model.safetensors' });
    });
});
