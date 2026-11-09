import type { Plugin } from '../../plugin.js';
import { CorporateController, CorporateService, DealsController } from './corporate.js';
import { DiligenceController, DiligenceService } from './diligence.js';

const plugin: Plugin = {
  name: 'corporate',
  controllers: [CorporateController, DealsController, DiligenceController],
  providers: [CorporateService, DiligenceService],
};

export default plugin;
