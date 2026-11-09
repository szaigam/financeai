import type { Plugin } from '../../plugin.js';
import { PitchbooksController, PitchbooksService } from './pitchbooks.js';

const plugin: Plugin = {
  name: 'pitchbooks',
  controllers: [PitchbooksController],
  providers: [PitchbooksService],
};

export default plugin;
