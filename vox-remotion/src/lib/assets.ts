import {staticFile} from 'remotion';

// URL schemes are case-insensitive (the schemas and vox-mcp accept HTTPS://... too).
export const resolveAsset = (path: string): string =>
  /^https?:\/\//i.test(path) ? path : staticFile(path);
