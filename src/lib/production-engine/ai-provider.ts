import fs from 'node:fs/promises';
import path from 'node:path';
import {
  audioFormat, createJob, EngineScope, ProductionError, probeDuration, readScopedAsset,
  requireEngineScope, runMediaCommand, text,
} from './runtime';

export { ProductionError, withEngineScope } from './runtime';
export type { EngineScope } from './runtime';

export function getAzureOpenAiConfig() {
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT?.trim().replace(/\/+$/, '');
  const apiKey = process.env.AZURE_OPENAI_API_KEY?.trim();
  const deployment = process.env.AZURE_OPENAI_DEPLOYMENT?.trim();
  const apiVersion = process.env.AZURE_OPENAI_API_VERSION?.trim() || '2024-10-21';
  if (!endpoint || !apiKey || !deployment) return null;
  let parsed: URL;
  try { parsed = new URL(endpoint); }
  catch { throw new ProductionError('AZURE_OPENAI_ENDPOINT must be a valid HTTPS endpoint.', 'AI_CONFIGURATION', 503); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new ProductionError('AZURE_OPENAI_ENDPOINT must be an HTTPS origin without credentials or a path.', 'AI_CONFIGURATION', 503);
  }
  return { endpoint, apiKey, deployment, apiVersion };
}

function validateOpenAiBaseUrl(raw: string, label: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  let parsed: URL;
  try { parsed = new URL(trimmed); }
  catch { throw new ProductionError(`${label} must be a valid URL.`, 'AI_CONFIGURATION', 503); }
  const isLoopback = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(parsed.hostname.toLowerCase());
  if ((parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new ProductionError(`${label} must be HTTPS (or HTTP localhost for local Ollama/vLLM) without credentials or query strings.`, 'AI_CONFIGURATION', 503);
  }
  return trimmed;
}

export function getOpenAiCompatibleConfig() {
  const model = process.env.OPENAI_MODEL?.trim();
  const rawBase = process.env.OPENAI_BASE_URL?.trim();
  const apiKey = process.env.OPENAI_API_KEY?.trim() || '';
  if (!model || (!apiKey && !rawBase)) return null;
  const baseUrl = validateOpenAiBaseUrl(rawBase || 'https://api.openai.com/v1', 'OPENAI_BASE_URL');
  const isLoopback = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(new URL(baseUrl).hostname.toLowerCase());
  if (!apiKey && !isLoopback) {
    throw new ProductionError('OPENAI_API_KEY is required for non-local OpenAI-compatible endpoints.', 'AI_CONFIGURATION', 503);
  }
  const visionModel = process.env.OPENAI_VISION_MODEL?.trim() || model;
  return { baseUrl, apiKey, model, visionModel };
}

export function getActiveAiProvider(): { provider: 'azure-openai' | 'openai-compatible'; model: string; visionModel: string } | null {
  const azure = getAzureOpenAiConfig();
  if (azure) return { provider: 'azure-openai', model: azure.deployment, visionModel: azure.deployment };
  const openai = getOpenAiCompatibleConfig();
  if (openai) return { provider: 'openai-compatible', model: openai.model, visionModel: openai.visionModel };
  return null;
}

export function getAzureSpeechConfig() {
  const key = process.env.AZURE_SPEECH_KEY?.trim();
  const region = process.env.AZURE_SPEECH_REGION?.trim();
  const defaultVoice = process.env.AZURE_SPEECH_VOICE?.trim() || 'en-US-AvaMultilingualNeural';
  if (!key || !region) return null;
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(region) || !/^[a-zA-Z0-9-]{3,100}Neural$/.test(defaultVoice)) {
    throw new ProductionError('Set a valid AZURE_SPEECH_REGION and neural AZURE_SPEECH_VOICE.', 'SPEECH_CONFIGURATION', 503);
  }
  return { key, region, defaultVoice };
}

export function getOpenAiTtsConfig() {
  const rawBase = (process.env.OPENAI_TTS_BASE_URL || process.env.OPENAI_BASE_URL)?.trim();
  const apiKey = (process.env.OPENAI_TTS_API_KEY || process.env.OPENAI_API_KEY)?.trim() || '';
  const explicitModel = process.env.OPENAI_TTS_MODEL?.trim();
  if (!explicitModel && !process.env.OPENAI_TTS_BASE_URL && !apiKey) return null;
  if (!apiKey && !rawBase) return null;
  const baseUrl = validateOpenAiBaseUrl(rawBase || 'https://api.openai.com/v1', 'OPENAI_TTS_BASE_URL');
  const isLoopback = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(new URL(baseUrl).hostname.toLowerCase());
  if (!apiKey && !isLoopback) return null;
  return { baseUrl, apiKey, model: explicitModel || 'gpt-4o-mini-tts' };
}

export function getActiveSpeechProvider(): 'azure-speech' | 'openai-tts' | null {
  if (getAzureSpeechConfig()) return 'azure-speech';
  if (getOpenAiTtsConfig()) return 'openai-tts';
  return null;
}

export function getSttConfig() {
  const azure = getAzureOpenAiConfig();
  const azureWhisper = process.env.AZURE_OPENAI_WHISPER_DEPLOYMENT?.trim();
  if (azure && azureWhisper) {
    return {
      provider: 'azure-whisper' as const,
      url: `${azure.endpoint}/openai/deployments/${encodeURIComponent(azureWhisper)}/audio/transcriptions?api-version=${encodeURIComponent(azure.apiVersion)}`,
      headers: { 'api-key': azure.apiKey } as Record<string, string>,
      model: azureWhisper,
    };
  }
  const rawBase = (process.env.OPENAI_STT_BASE_URL || process.env.OPENAI_BASE_URL)?.trim();
  const apiKey = (process.env.OPENAI_STT_API_KEY || process.env.OPENAI_API_KEY)?.trim() || '';
  const explicitModel = process.env.OPENAI_STT_MODEL?.trim();
  if (!explicitModel && !process.env.OPENAI_STT_BASE_URL && !apiKey) return null;
  if (!apiKey && !rawBase) return null;
  const baseUrl = validateOpenAiBaseUrl(rawBase || 'https://api.openai.com/v1', 'OPENAI_STT_BASE_URL');
  const isLoopback = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(new URL(baseUrl).hostname.toLowerCase());
  if (!apiKey && !isLoopback) return null;
  return {
    provider: 'openai-whisper' as const,
    url: `${baseUrl}/audio/transcriptions`,
    headers: (apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) as Record<string, string>,
    model: explicitModel || 'whisper-1',
  };
}

export function getActiveSttProvider(): 'azure-whisper' | 'openai-whisper' | null {
  return getSttConfig()?.provider ?? null;
}

async function responseBytes(response: Response, limit: number): Promise<Buffer> {
  if (!response.body) throw new ProductionError('Azure returned an empty response.', 'PROVIDER_EMPTY_RESPONSE', 502);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new ProductionError('Azure response exceeded the allowed size.', 'PROVIDER_RESPONSE_TOO_LARGE', 502);
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks);
}

async function providerRequest(url: string, init: RequestInit, limit: number): Promise<Buffer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal, redirect: 'error' });
    if (!response.ok) {
      await response.body?.cancel();
      throw new ProductionError(
        response.status === 429
          ? 'Azure rate limit reached. Retry later or increase the deployment quota.'
          : `Azure request failed (HTTP ${response.status}). Verify the configured credentials, deployment, region, and access permissions.`,
        'PROVIDER_REQUEST_FAILED', response.status === 429 ? 429 : 502,
      );
    }
    return await responseBytes(response, limit);
  } catch (error) {
    if (error instanceof ProductionError) throw error;
    throw new ProductionError('Azure is unavailable or timed out. Verify connectivity and provider configuration.', 'PROVIDER_UNAVAILABLE', 502);
  } finally { clearTimeout(timer); }
}

type ChatMessage = {
  role: 'system' | 'user';
  content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;
};

async function callLlmMessages(
  messages: ChatMessage[],
  maxCompletionTokens = 2048,
  useVision = false,
): Promise<{ ok: boolean; text: string; provider: 'azure-openai' | 'openai-compatible'; model: string }> {
  if (!Number.isInteger(maxCompletionTokens) || maxCompletionTokens < 1 || maxCompletionTokens > 16_000) {
    throw new ProductionError('maxCompletionTokens must be an integer between 1 and 16000.', 'INVALID_INPUT', 400);
  }
  const azure = getAzureOpenAiConfig();
  const openai = azure ? null : getOpenAiCompatibleConfig();
  if (!azure && !openai) {
    throw new ProductionError(
      'Configure OPENAI_API_KEY + OPENAI_MODEL (or OPENAI_BASE_URL for Ollama/vLLM), or Azure OpenAI credentials, to use AI generation.',
      'AI_NOT_CONFIGURED', 503,
    );
  }
  const url = azure
    ? `${azure.endpoint}/openai/deployments/${encodeURIComponent(azure.deployment)}/chat/completions?api-version=${encodeURIComponent(azure.apiVersion)}`
    : `${openai!.baseUrl}/chat/completions`;
  const headers: Record<string, string> = azure
    ? { 'Content-Type': 'application/json', 'api-key': azure.apiKey }
    : { 'Content-Type': 'application/json', ...(openai!.apiKey ? { Authorization: `Bearer ${openai!.apiKey}` } : {}) };
  const payload = azure
    ? { messages, max_completion_tokens: maxCompletionTokens }
    : { model: useVision ? openai!.visionModel : openai!.model, messages, max_tokens: maxCompletionTokens };

  const buffer = await providerRequest(url, { method: 'POST', headers, body: JSON.stringify(payload) }, 2 * 1024 * 1024);
  let data;
  try { data = JSON.parse(buffer.toString('utf8')); }
  catch { throw new ProductionError('The AI provider returned invalid response JSON.', 'PROVIDER_INVALID_RESPONSE', 502); }
  const choice = data?.choices?.[0];
  if (choice?.finish_reason && !['stop', 'end_turn'].includes(choice.finish_reason)) {
    throw new ProductionError('AI generation was truncated or filtered. Shorten the request or review its content.', 'AI_INCOMPLETE_RESPONSE', 502);
  }
  const content = choice?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new ProductionError('The AI provider returned no generated content.', 'PROVIDER_EMPTY_RESPONSE', 502);
  }
  return {
    ok: true,
    text: content.trim(),
    provider: azure ? 'azure-openai' : 'openai-compatible',
    model: typeof data.model === 'string' ? data.model : (azure ? azure.deployment : (useVision ? openai!.visionModel : openai!.model)),
  };
}

function parseJsonResponse<T>(raw: string): T {
  const stripped = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  let data: T;
  try { data = JSON.parse(stripped) as T; }
  catch { throw new ProductionError('The AI provider did not return valid JSON. Retry generation.', 'AI_INVALID_JSON', 502); }
  if (data === null || typeof data !== 'object') {
    throw new ProductionError('The AI provider returned a JSON primitive instead of a structured result.', 'AI_INVALID_JSON', 502);
  }
  return data;
}

export async function callAzureOpenAiChat(
  systemPrompt: string, userPrompt: string, maxCompletionTokens = 2048,
): Promise<{ ok: boolean; text: string; model: string; provider: 'azure-openai' | 'openai-compatible' }> {
  text(systemPrompt, 'systemPrompt', 32_000, true);
  text(userPrompt, 'userPrompt', 100_000, true);
  return callLlmMessages([{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }], maxCompletionTokens, false);
}

export async function callAzureOpenAiJson<T>(
  systemPrompt: string, userPrompt: string, _fallback?: T,
): Promise<{ data: T; provider: 'azure-openai' | 'openai-compatible'; model: string }> {
  const result = await callAzureOpenAiChat(`${systemPrompt}\nRespond only with valid JSON, without markdown fences.`, userPrompt, 4000);
  return { data: parseJsonResponse<T>(result.text), provider: result.provider, model: result.model };
}

export async function callVisionJson<T>(
  systemPrompt: string, userPrompt: string, imageDataUrls: string[],
): Promise<{ data: T; provider: 'azure-openai' | 'openai-compatible'; model: string }> {
  text(systemPrompt, 'systemPrompt', 32_000, true);
  text(userPrompt, 'userPrompt', 32_000, true);
  if (!imageDataUrls.length || imageDataUrls.length > 4) {
    throw new ProductionError('Supply between 1 and 4 images for visual analysis.', 'INVALID_INPUT', 400);
  }
  for (const img of imageDataUrls) {
    if (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(img)) {
      throw new ProductionError('Vision analysis requires validated PNG, JPEG, or WebP workspace images.', 'INVALID_IMAGE', 400);
    }
  }
  const result = await callLlmMessages([
    { role: 'system', content: `${systemPrompt}\nRespond only with valid JSON, without markdown fences.` },
    {
      role: 'user',
      content: [
        { type: 'text', text: userPrompt },
        ...imageDataUrls.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
      ],
    },
  ], 3000, true);
  return { data: parseJsonResponse<T>(result.text), provider: result.provider, model: result.model };
}

const voices: Record<string, string> = {
  'ava-natural': 'en-US-AvaMultilingualNeural', 'marcus-exec': 'en-US-AndrewMultilingualNeural',
  'elena-warm': 'en-US-EmmaMultilingualNeural', 'liam-crisp': 'en-US-BrianMultilingualNeural',
  'sophia-studio': 'en-US-AriaNeural', 'noah-calm': 'en-US-GuyNeural',
  'chloe-bright': 'en-US-JennyNeural', 'julian-british': 'en-GB-RyanNeural',
  'maya-conversational': 'en-GB-SoniaNeural', 'mateo-global': 'en-US-SteffanNeural',
  'aria-narrative': 'en-AU-NatashaNeural', 'xiaoxiao-zh': 'zh-CN-XiaoxiaoMultilingualNeural',
  'yunxi-zh': 'zh-CN-YunxiNeural', 'nanami-ja': 'ja-JP-NanamiNeural',
  'keita-ja': 'ja-JP-KeitaNeural', 'sunhi-ko': 'ko-KR-SunHiNeural', 'injoon-ko': 'ko-KR-InJoonNeural',
};
export function recommendedVoiceForLocale(locale?: string): string {
  const code = (locale || '').toLowerCase();
  if (code.startsWith('zh')) return 'xiaoxiao-zh';
  if (code.startsWith('ja')) return 'nanami-ja';
  if (code.startsWith('ko')) return 'sunhi-ko';
  return 'ava-natural';
}
function xml(value: string) {
  return value.replace(/[<>&"']/g, (character) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[character]!);
}

const openaiVoiceMap: Record<string, string> = {
  'ava-natural': 'coral', 'marcus-exec': 'onyx', 'elena-warm': 'shimmer',
  'liam-crisp': 'echo', 'sophia-studio': 'nova', 'noah-calm': 'sage',
  'chloe-bright': 'alloy', 'julian-british': 'fable',
  'xiaoxiao-zh': 'nova', 'yunxi-zh': 'onyx', 'nanami-ja': 'shimmer',
  'keita-ja': 'echo', 'sunhi-ko': 'coral', 'injoon-ko': 'onyx',
};
const nativeOpenAiVoices = new Set(['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse']);

export async function synthesizeSpeechAudio(
  rawScript: string, voiceId = 'ava-natural',
  pronunciations: Array<{ word: string; replacement: string }> = [],
  locale?: string, scope?: EngineScope,
): Promise<{
  audioUrl: string; processedScript: string; durationSec: number;
  provider: 'azure-speech' | 'openai-tts'; neuralVoice: string; xmlLang: string;
}> {
  requireEngineScope(scope);
  let processedScript = text(rawScript, 'script', 6000, true);
  if (!Array.isArray(pronunciations) || pronunciations.length > 100) {
    throw new ProductionError('At most 100 pronunciation rules are allowed.', 'INVALID_INPUT', 400);
  }
  for (const rule of pronunciations) {
    const word = text(rule?.word, 'pronunciation word', 100, true);
    const replacement = text(rule?.replacement, 'pronunciation replacement', 200, true);
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    processedScript = processedScript.replace(new RegExp(escaped, 'gi'), () => replacement);
    text(processedScript, 'processed script', 6000, true);
  }
  const azureCfg = getAzureSpeechConfig();
  const openaiTtsCfg = azureCfg ? null : getOpenAiTtsConfig();
  if (!azureCfg && !openaiTtsCfg) {
    throw new ProductionError('Configure Azure Speech (AZURE_SPEECH_KEY + AZURE_SPEECH_REGION) or OpenAI-compatible TTS (OPENAI_API_KEY) to generate neural speech.', 'SPEECH_NOT_CONFIGURED', 503);
  }

  let audio: Buffer;
  let neuralVoice: string;
  let xmlLang: string;
  let provider: 'azure-speech' | 'openai-tts';

  if (azureCfg) {
    provider = 'azure-speech';
    neuralVoice = voices[voiceId] || (voiceId === 'default' ? azureCfg.defaultVoice : voiceId);
    if (typeof neuralVoice !== 'string' || !/^[a-z]{2}-[A-Z]{2}-[a-zA-Z0-9]+Neural$/.test(neuralVoice)) {
      throw new ProductionError('Select a supported Azure neural voice.', 'INVALID_VOICE', 400);
    }
    const languageAliases: Record<string, string> = { en: 'en-US', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', pt: 'pt-BR' };
    xmlLang = locale ? languageAliases[locale] || locale : neuralVoice.split('-').slice(0, 2).join('-');
    if (!/^[a-z]{2,3}-[A-Z]{2}$/.test(xmlLang)) {
      throw new ProductionError('locale must be a supported language-region code such as en-US.', 'INVALID_LOCALE', 400);
    }
    audio = await providerRequest(`https://${azureCfg.region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': azureCfg.key, 'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-96kbitrate-mono-mp3', 'User-Agent': 'Showreel',
      },
      body: `<speak version="1.0" xml:lang="${xml(xmlLang)}"><voice name="${xml(neuralVoice)}">${xml(processedScript)}</voice></speak>`,
    }, 4 * 1024 * 1024);
  } else {
    provider = 'openai-tts';
    neuralVoice = openaiVoiceMap[voiceId] || (nativeOpenAiVoices.has(voiceId) ? voiceId : 'coral');
    if (!nativeOpenAiVoices.has(neuralVoice)) {
      throw new ProductionError('Select a supported TTS voice.', 'INVALID_VOICE', 400);
    }
    xmlLang = locale || 'en-US';
    audio = await providerRequest(`${openaiTtsCfg!.baseUrl}/audio/speech`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(openaiTtsCfg!.apiKey ? { Authorization: `Bearer ${openaiTtsCfg!.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: openaiTtsCfg!.model,
        voice: neuralVoice,
        input: processedScript,
        response_format: 'mp3',
      }),
    }, 8 * 1024 * 1024);
  }

  const job = await createJob(scope);
  try {
    const output = path.join(job.directory, 'speech.mp3');
    await fs.writeFile(output, audio, { mode: 0o600, flag: 'wx' });
    const format = audioFormat(audio);
    if (format !== 'mp3') throw new ProductionError('The speech provider did not return valid MP3 audio.', 'PROVIDER_INVALID_RESPONSE', 502);
    const durationSec = await probeDuration(output, 'mp3');
    const audioUrl = await job.publish('speech.mp3', 'audio');
    await job.cleanup();
    return { audioUrl, processedScript, durationSec, provider, neuralVoice, xmlLang };
  } catch (error) {
    await job.cleanup();
    throw error;
  }
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

export async function transcribeWorkspaceMedia(
  assetUrl: string,
  options: { language?: string } = {},
  scope?: EngineScope,
): Promise<{
  text: string;
  language: string;
  durationSec: number;
  segments: TranscriptSegment[];
  provider: 'azure-whisper' | 'openai-whisper';
  model: string;
}> {
  requireEngineScope(scope);
  const cfg = getSttConfig();
  if (!cfg) {
    throw new ProductionError(
      'Configure OpenAI-compatible STT (OPENAI_API_KEY / OPENAI_STT_MODEL) or AZURE_OPENAI_WHISPER_DEPLOYMENT to transcribe video audio.',
      'STT_NOT_CONFIGURED', 503,
    );
  }
  const sourceBytes = await readScopedAsset(text(assetUrl, 'media URL', 2048, true), scope, 60 * 1024 * 1024);
  const job = await createJob(scope);
  try {
    const inputPath = path.join(job.directory, 'source-media');
    const audioPath = path.join(job.directory, 'speech-track.mp3');
    await fs.writeFile(inputPath, sourceBytes, { mode: 0o600, flag: 'wx' });
    await runMediaCommand('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
      '-i', inputPath, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', '-f', 'mp3', audioPath,
    ], 120_000);
    const extracted = await fs.readFile(audioPath);
    if (!extracted.byteLength || extracted.byteLength > 24 * 1024 * 1024) {
      throw new ProductionError('Extracted audio track is empty or exceeds the 24 MB transcription limit.', 'INVALID_AUDIO', 422);
    }
    const durationSec = await probeDuration(audioPath, 'mp3');
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(extracted)], { type: 'audio/mpeg' }), 'recording.mp3');
    form.append('model', cfg.model);
    form.append('response_format', 'verbose_json');
    if (options.language && /^[a-z]{2}(?:-[A-Z]{2})?$/.test(options.language)) {
      form.append('language', options.language.split('-')[0]);
    }
    const raw = await providerRequest(cfg.url, { method: 'POST', headers: cfg.headers, body: form }, 4 * 1024 * 1024);
    let parsed: { text?: string; language?: string; duration?: number; segments?: Array<{ start?: number; end?: number; text?: string }> };
    try { parsed = JSON.parse(raw.toString('utf8')); }
    catch { throw new ProductionError('The transcription provider returned invalid JSON.', 'PROVIDER_INVALID_RESPONSE', 502); }
    const fullText = typeof parsed.text === 'string' ? parsed.text.trim() : '';
    const segments: TranscriptSegment[] = Array.isArray(parsed.segments)
      ? parsed.segments
          .filter((s) => typeof s?.text === 'string' && s.text.trim())
          .map((s) => ({
            start: Math.max(0, Number(s.start) || 0),
            end: Math.max(0.1, Number(s.end) || durationSec),
            text: String(s.text).trim().slice(0, 2000),
          }))
      : (fullText ? [{ start: 0, end: durationSec, text: fullText.slice(0, 2000) }] : []);
    await job.cleanup();
    return {
      text: fullText,
      language: typeof parsed.language === 'string' ? parsed.language : (options.language || 'en'),
      durationSec: typeof parsed.duration === 'number' && parsed.duration > 0 ? parsed.duration : durationSec,
      segments,
      provider: cfg.provider,
      model: cfg.model,
    };
  } catch (error) {
    await job.cleanup();
    throw error;
  }
}
