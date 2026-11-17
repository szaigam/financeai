import type { Plugin } from '../../plugin.js';
import { DataQualityController, DataQualityService } from './data-quality.js';

const plugin: Plugin = {
  name: 'data-quality',
  controllers: [DataQualityController],
  providers: [DataQualityService],
};

export default plugin;
