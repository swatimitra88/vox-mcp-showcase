import React from 'react';
import type {OverlayCue} from '../overlays';
import type {Theme} from '../types';
import {Board, FamilyTree} from './overlays/Boards';
import {DateBox, DocumentReceipt, PortraitCard, StatCounter} from './overlays/SideDevices';
import {KineticQuote, Rate} from './overlays/TextCards';
import {ThenNow} from './overlays/ThenNow';
import {Verse} from './overlays/Verse';

/**
 * Documentary overlay devices. Place each cue in its own <Sequence> (frame 0 = the cue's start),
 * paint them in OVERLAY_Z_ORDER and mute captions under isFullFrameOverlay() cues (see ../overlays.ts).
 * besideStat (date cues): an upper-right stat overlaps the cue in time, so the date keeps clear of it.
 * Every size derives from the frame, so the same cue lays out in landscape, portrait and square.
 */
export const OverlayView: React.FC<{cue: OverlayCue; theme: Theme; besideStat?: boolean}> = ({cue, theme, besideStat}) => {
  switch (cue.type) {
    case 'date':
      return <DateBox cue={cue} theme={theme} besideStat={besideStat} />;
    case 'stat':
      return <StatCounter cue={cue} theme={theme} />;
    case 'document':
      return <DocumentReceipt cue={cue} theme={theme} />;
    case 'portrait':
      return <PortraitCard cue={cue} theme={theme} />;
    case 'tree':
      return <FamilyTree cue={cue} theme={theme} />;
    case 'board':
      return <Board cue={cue} theme={theme} />;
    case 'thenNow':
      return <ThenNow cue={cue} theme={theme} />;
    case 'rate':
      return <Rate cue={cue} theme={theme} />;
    case 'quote':
      return <KineticQuote cue={cue} theme={theme} />;
    case 'verse':
      return <Verse cue={cue} theme={theme} />;
    default:
      return null;
  }
};

export {Board, DateBox, DocumentReceipt, FamilyTree, KineticQuote, PortraitCard, Rate, StatCounter, ThenNow, Verse};
