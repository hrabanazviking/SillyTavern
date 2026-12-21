/**
 * RFST-026 LIVE PROOF - SDNext source against a REAL SDNext.
 * Runs ONLY when RFST_LIVE_SDNEXT_URL is set, e.g.
 *   RFST_LIVE_SDNEXT_URL=http://<picture-host>:7861 npm run test:unit -- sdnext-live-proof
 * The real ST router (src/endpoints/stable-diffusion.js) is
 * mounted in Express; nothing on the SDNext path is mocked
 * (only secrets.js, ST-internal plumbing). Tiny generation
 * (256x256, 4 steps). When RFST_LIVE_SDNEXT_OUT is set, the
 * proof PNG is also written there for the house record.
 */
import fs from 'node:fs';
import { describe, test, expect, jest, beforeAll, afterAll } from '@jest/globals';
jest.unstable_mockModule('../src/endpoints/secrets.js', () => ({ readSecret: jest.fn(), SECRET_KEYS: {} }));
// Upstream 1.20.x: src/endpoints/stable-diffusion.js imports src/nanogpt-host.js, which calls getConfigValue at module load and process.exit(1)s with no config path set in tests. Mock it exactly as upstream's own tests/stable-diffusion.test.js does. Any suite importing the real stable-diffusion router MUST carry both this mock and the secrets.js mock. See campaign/STATE.md upstream-sync notes.
jest.unstable_mockModule('../src/nanogpt-host.js', () => ({ NANOGPT_HOST: 'https://nano-gpt.com' }));
const SDN_URL = process.env.RFST_LIVE_SDNEXT_URL;
const SDN_MODEL = process.env.RFST_LIVE_SDNEXT_MODEL || '';
const SDN_OUT = process.env.RFST_LIVE_SDNEXT_OUT || '';
const describeLive = SDN_URL ? describe : describe.skip;
describeLive('RFST-026 LIVE PROOF - real SDNext behind the real router', () => {
    let stBase; let stServer; let model = SDN_MODEL;
    beforeAll(async () => {
        const { default: express } = await import('express');
        const { router } = await import('../src/endpoints/stable-diffusion.js');
        const app = express(); app.use(express.json()); app.use(router);
        stServer = app.listen(0, '127.0.0.1');
        await new Promise((r) => stServer.once('listening', r));
        stBase = `http://127.0.0.1:${stServer.address().port}`;
    });
    afterAll(async () => { await new Promise((r) => stServer.close(r)); });
    test('ping + models against the real SDNext', async () => {
        const ping = await fetch(`${stBase}/sdnext/ping`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: SDN_URL }) });
        expect(ping.status).toBe(200);
        const models = await (await fetch(`${stBase}/sdnext/models`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: SDN_URL }) })).json();
        expect(Array.isArray(models)).toBe(true);
        expect(models.length).toBeGreaterThan(0);
        if (!model) model = models[0].value;
        console.log(`RFST-026 live: ${models.length} models, using ${model}`);
    });
    test('generate: a real image comes back through /sdnext/generate', async () => {
        const res = await fetch(`${stBase}/sdnext/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: SDN_URL, prompt: 'a red lighthouse on a rocky shore at dawn, photograph', negative_prompt: 'blurry, low quality', steps: 4, width: 256, height: 256, seed: 20261128, sampler_name: 'Euler a', model }) });
        if (!res.ok) throw new Error(`generate failed: ${res.status}`);
        const data = await res.json();
        expect(Array.isArray(data.images)).toBe(true);
        const bytes = Buffer.from(data.images[0], 'base64');
        // SDNext's default output format is JPEG; PNG is equally
        // valid. Assert a real image by magic bytes, either way.
        const isPng = bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47]));
        const isJpeg = bytes[0] === 0xFF && bytes[1] === 0xD8;
        expect(isPng || isJpeg).toBe(true);
        expect(bytes.length).toBeGreaterThan(3000);
        console.log(`RFST-026 live: generated ${isPng ? 'PNG' : 'JPEG'} ${bytes.length} bytes via ${SDN_URL}`);
        if (SDN_OUT) { fs.writeFileSync(SDN_OUT, bytes); console.log(`RFST-026 live: proof frame written to ${SDN_OUT}`); }
    }, 900_000);
});
