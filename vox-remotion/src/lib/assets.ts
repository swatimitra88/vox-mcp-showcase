import {staticFile} from 'remotion';

export const resolveAsset = (path: string): string =>
  /^https?:\/\//.test(path) ? path : staticFile(path);
