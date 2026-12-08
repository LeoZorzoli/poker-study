/**
 * Historiales de manos: lectura de archivos, parser multi-sala y anonimización de rivales.
 * Ver `README.md` en esta carpeta.
 */
export * from './types';
export { newRegistry, playerLabel, ANONYMOUS_NAME, type RivalRegistry } from './anonymize';
export { parseHistory, splitHands, type ParseOptions, type ParseOutput } from './parse';
export { readHistoryFiles, unzip, decodeText, type HistoryFile } from './files';
export { invested, won, netResult, heroNetBb } from './results';
export { verifyHand, summaryMarkers } from './verify';
export { SUPPORTED_SITES } from './sites';
