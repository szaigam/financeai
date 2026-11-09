import type { Plugin } from '../../plugin.js';
import { PurchasingController, PurchasingService } from './purchasing.js';

const plugin: Plugin = {
  name: 'purchasing',
  controllers: [PurchasingController],
  providers: [PurchasingService],
};

export default plugin;
