import type { Plugin } from '../../plugin.js';
import { CollectionsController, CollectionsService } from './collections.js';

const plugin: Plugin = {
  name: 'collections',
  controllers: [CollectionsController],
  providers: [CollectionsService],
};

export default plugin;
