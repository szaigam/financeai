import type { Plugin } from '../../plugin.js';
import { AssuranceController, AssuranceService, RiskController } from './assurance.js';

const plugin: Plugin = {
  name: 'assurance',
  controllers: [RiskController, AssuranceController],
  providers: [AssuranceService],
};

export default plugin;
