import type { Plugin } from '../../plugin.js';
import { ConnectorsController, ConnectorsService, FeedsController } from './connectors.js';

const plugin: Plugin = {
  name: 'connectors',
  controllers: [ConnectorsController, FeedsController],
  providers: [ConnectorsService],
};

export default plugin;
