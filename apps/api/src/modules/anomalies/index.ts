import type { Plugin } from '../../plugin.js';
import { AnomaliesController, AnomaliesService } from './anomalies.js';

const plugin: Plugin = {
  name: 'anomalies',
  controllers: [AnomaliesController],
  providers: [AnomaliesService],
};

export default plugin;
