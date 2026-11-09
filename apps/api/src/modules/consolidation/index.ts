import type { Plugin } from '../../plugin.js';
import { ConsolidationController, ConsolidationService } from './consolidation.js';

const plugin: Plugin = {
  name: 'consolidation',
  controllers: [ConsolidationController],
  providers: [ConsolidationService],
};
export default plugin;
