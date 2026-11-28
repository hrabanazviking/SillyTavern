/**
 * SDNext as a first-class image-generation source (RFST-026).
 *
 * SDNext (vladmandic/sdnext) speaks the same /sdapi/v1 API as
 * AUTOMATIC1111 (txt2img, options, sd-models, samplers), and
 * upstream SillyTavern already reaches it through the legacy
 * browser source value `vlad`. This fork, however, distinguishes
 * its image backends by name in its own registry/router layer
 * (RFST-013..015, ComfyUI), so SDNext gets its own named source
 * here instead of hiding behind the generic A1111/`vlad` labels:
 *
 *  - source id `sdnext`, browser source value `sdnext` (the
 *    legacy `vlad` value remains an accepted alias and is never
 *    removed - options multiply, never replace);
 *  - its endpoint comes from configuration only, in precedence
 *    order: explicit per-request/settings URL, environment
 *    (SDNEXT_URL / SILLYTAVERN_SDNEXT_URL), server config.yaml
 *    (`imageGeneration.sdnext.url`), then the local default
 *    (hostname only - no IP address is ever hardcoded here);
 *  - `imageGeneration.defaultSource` in config.yaml selects the
 *    house default source; the house picture computer runs
 *    SDNext as its default image app, so the shipped default
 *    config sets `sdnext`, while `comfyui` stays fully selectable;
 *  - a registry entry for the SDNext txt2img path, built on the
 *    RFST-014 registry contracts, so the RFST-015 router can
 *    select SDNext (or be overridden back to a ComfyUI workflow)
 *    without the shipped DEFAULT_IMAGE_REGISTRY changing shape.
 *
 * This core is dependency-free and never contacts a server:
 * callers inject fetches, exactly as RFST-013..017 cores do.
 */
import { emptyBenchmarks, validateEntry } from './image-registry-core.js';

export const SD_API_PATHS = Object.freeze({
    txt2img: '/sdapi/v1/txt2img',
    img2img: '/sdapi/v1/img2img',
    options: '/sdapi/v1/options',
    models: '/sdapi/v1/sd-models',
    samplers: '/sdapi/v1/samplers',
    upscalers: '/sdapi/v1/upscalers',
    progress: '/sdapi/v1/progress',
    interrupt: '/sdapi/v1/interrupt',
});

export const IMAGE_SOURCES = Object.freeze([
    Object.freeze({ id: 'sdnext', label: 'SDNext', api: 'sdapi-v1', browserSource: 'sdnext', legacyBrowserSources: Object.freeze(['vlad']), serverPrefix: '/sdnext' }),
    Object.freeze({ id: 'comfyui', label: 'ComfyUI', api: 'comfyui-workflow', browserSource: 'comfy', legacyBrowserSources: Object.freeze([]), serverPrefix: '/comfy' }),
    Object.freeze({ id: 'auto', label: 'Stable Diffusion Web UI (AUTOMATIC1111)', api: 'sdapi-v1', browserSource: 'auto', legacyBrowserSources: Object.freeze([]), serverPrefix: '' }),
]);

export const IMAGE_SOURCE_IDS = Object.freeze(IMAGE_SOURCES.map((s) => s.id));
export const DEFAULT_SDNEXT_URL = 'http://localhost:7860';
export const CONFIG_KEY_SDNEXT_URL = 'imageGeneration.sdnext.url';
export const CONFIG_KEY_DEFAULT_SOURCE = 'imageGeneration.defaultSource';

function isPlainObject(v) { return Boolean(v) && typeof v === 'object' && !Array.isArray(v); }
function clean(v) { return typeof v === 'string' ? v.trim() : ''; }

/** Maps any accepted source spelling (incl. legacy `vlad`/`comfy`) to a canonical source id, or null. */
export function canonicalImageSource(value) {
    const v = clean(value).toLowerCase();
    if (!v) return null;
    for (const s of IMAGE_SOURCES) {
        if (s.id === v || s.browserSource === v || s.legacyBrowserSources.includes(v)) return s.id;
    }
    return null;
}

export function getImageSource(id) {
    const canonical = canonicalImageSource(id);
    return IMAGE_SOURCES.find((s) => s.id === canonical) || null;
}

/** Validates/normalizes an endpoint: absolute http(s), no embedded credentials, no trailing slash. */
export function validateSdNextEndpoint(value) {
    const raw = clean(value);
    if (!raw) return { ok: true, url: '', error: null };
    let parsed;
    try { parsed = new URL(raw); } catch { return { ok: false, url: '', error: 'invalid_url' }; }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false, url: '', error: 'unsupported_protocol' };
    if (parsed.username || parsed.password) return { ok: false, url: '', error: 'embedded_credentials' };
    if (!parsed.hostname) return { ok: false, url: '', error: 'missing_host' };
    parsed.hash = '';
    return { ok: true, url: parsed.toString().replace(/\/$/, ''), error: null };
}

function configValue(config, path) {
    let node = config;
    for (const key of path.split('.')) { if (!isPlainObject(node)) return ''; node = node[key]; }
    return typeof node === 'string' ? node : '';
}

/**
 * Resolves the SDNext endpoint from configuration only.
 * Precedence: explicit > env > config.yaml object > local default.
 * @returns {{url: string, via: string, valid: boolean, error: string|null}}
 */
export function resolveSdNextEndpoint({ explicit = '', env = {}, config = null } = {}) {
    const candidates = [
        ['explicit', clean(explicit)],
        ['env', clean(env.SDNEXT_URL) || clean(env.SILLYTAVERN_SDNEXT_URL)],
        ['config', configValue(config, CONFIG_KEY_SDNEXT_URL)],
    ];
    for (const [via, value] of candidates) {
        if (!value) continue;
        const result = validateSdNextEndpoint(value);
        return { url: result.url, via, valid: result.ok, error: result.error };
    }
    return { url: DEFAULT_SDNEXT_URL, via: 'default', valid: true, error: null };
}

/**
 * Resolves which image source is the default: explicit setting wins,
 * then config `imageGeneration.defaultSource`, then the house
 * default `sdnext`. Unknown values fall back honestly to `sdnext`
 * only when nothing valid was configured, and the reason says so.
 */
export function resolveDefaultImageSource({ explicit = '', config = null } = {}) {
    const fromExplicit = canonicalImageSource(explicit);
    if (fromExplicit) return { source: fromExplicit, via: 'explicit' };
    const configured = configValue(config, CONFIG_KEY_DEFAULT_SOURCE) || (isPlainObject(config) && typeof config.defaultSource === 'string' ? config.defaultSource : '');
    const fromConfig = canonicalImageSource(configured);
    if (fromConfig) return { source: fromConfig, via: 'config' };
    if (configured) return { source: 'sdnext', via: 'fallback', reason: 'unknown_default_source' };
    return { source: 'sdnext', via: 'house-default' };
}

/** Registry entry for the SDNext txt2img path (RFST-014 shape). */
export const SDNEXT_REGISTRY_ENTRY = Object.freeze({
    id: 'sdnext-default-txt2img',
    kind: 'workflow',
    label: 'SDNext txt2img (sdapi-v1)',
    source: 'sdnext',
    availability: 'installed',
    categories: ['portrait', 'full-body', 'environment', 'illustration', 'scene-continuation', 'image-editing'],
    tags: ['txt2img', 'img2img', 'sdnext', 'general'],
    priority: 85,
    modelId: null,
    workflowFile: null,
    family: 'sdapi-checkpoint',
    familyBasis: 'sdapi-model-list',
    sizeBytes: null,
    license: 'unknown',
    benchmarks: emptyBenchmarks(),
});

export function validateSdNextEntry() { return validateEntry(SDNEXT_REGISTRY_ENTRY); }

/** Returns a NEW registry array with the SDNext entry added; the input (incl. the frozen default) is never mutated. */
export function registryWithSdNext(entries) {
    const list = Array.isArray(entries) ? entries : [];
    if (list.some((e) => e && e.id === SDNEXT_REGISTRY_ENTRY.id)) return [...list];
    return [...list, SDNEXT_REGISTRY_ENTRY];
}

/** Normalizes an SDNext /sdapi/v1/sd-models payload into {value,text} pairs, as the ST models routes answer. */
export function normalizeSdModels(data) {
    if (!Array.isArray(data)) return [];
    return data.filter((m) => m && typeof (m.title || m.model_name) === 'string').map((m) => {
        const title = m.title || m.model_name;
        return { value: title, text: title };
    });
}

/** Builds the /sdapi/v1/txt2img payload from ST generation fields; url/auth never leak into it. */
export function buildTxt2ImgPayload(body = {}) {
    const src = isPlainObject(body) ? body : {};
    const payload = {
        prompt: typeof src.prompt === 'string' ? src.prompt : '',
        negative_prompt: typeof src.negative_prompt === 'string' ? src.negative_prompt : '',
        steps: Number.isFinite(src.steps) ? src.steps : 20,
        cfg_scale: Number.isFinite(src.cfg_scale) ? src.cfg_scale : 7,
        width: Number.isFinite(src.width) ? src.width : 512,
        height: Number.isFinite(src.height) ? src.height : 512,
        seed: Number.isFinite(src.seed) ? src.seed : -1,
        sampler_name: typeof src.sampler_name === 'string' && src.sampler_name ? src.sampler_name : 'Euler a',
        batch_size: Number.isFinite(src.batch_size) ? src.batch_size : 1,
        n_iter: 1,
        restore_faces: Boolean(src.restore_faces),
    };
    if (typeof src.override_settings?.sd_model_checkpoint === 'string' && src.override_settings.sd_model_checkpoint) {
        payload.override_settings = { sd_model_checkpoint: src.override_settings.sd_model_checkpoint };
    } else if (typeof src.model === 'string' && src.model) {
        payload.override_settings = { sd_model_checkpoint: src.model };
    }
    return payload;
}

/** Extracts decoded image buffers info from a txt2img response without copying large data unnecessarily. */
export function summarizeTxt2ImgResponse(data) {
    if (!isPlainObject(data) || !Array.isArray(data.images)) return { ok: false, imageCount: 0, format: null };
    const first = data.images[0];
    const isPng = typeof first === 'string' && first.startsWith('iVBOR');
    return { ok: data.images.length > 0, imageCount: data.images.length, format: isPng ? 'png' : 'unknown' };
}
