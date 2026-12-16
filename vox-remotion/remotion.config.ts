// Applies to the CLI only (studio/render). Node APIs like renderMedia() need options passed directly.
import {Config} from '@remotion/cli/config';

Config.setEntryPoint('src/index.ts');
// Chrome Headless Shell 158 (Remotion 4.0.543) crashes on macOS 26 ("icudtl.dat not found in bundle").
// Chrome for Testing is the full .app bundle of the same version and renders fine.
Config.setChromeMode('chrome-for-testing');
Config.setRspack(true);
Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(90);
Config.setOverwriteOutput(true);
Config.setConcurrency(1);
