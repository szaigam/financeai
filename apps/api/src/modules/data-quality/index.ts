import type { Plugin } from '../../plugin.js';
import { DataQualityController, DataQualityService } from './data-quality.js';
import { SourceConflictsController, SourceConflictService } from './source-conflicts.js';

const plugin: Plugin = {
  name: 'data-quality',
  controllers: [DataQualityController, SourceConflictsController],
  providers: [DataQualityService, SourceConflictService],
};

export default plugin;
