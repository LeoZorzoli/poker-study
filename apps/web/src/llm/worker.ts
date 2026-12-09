/**
 * Web Worker del LLM: WebLLM corre acá, fuera del hilo de la página, así la descarga, la
 * compilación de shaders y la generación no traban la interfaz. La página le habla con
 * `CreateWebWorkerMLCEngine` (ver `webllm.ts`).
 */
import { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm';

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg: MessageEvent) => handler.onmessage(msg);
