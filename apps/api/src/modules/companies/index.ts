import type { Plugin } from '../../plugin.js';
import { CompaniesController, CompaniesService } from './companies.js';
import { CompanyDeletionController, CompanyDeletionService } from './deletion.js';

const plugin: Plugin = {
  name: 'companies',
  controllers: [CompaniesController, CompanyDeletionController],
  providers: [CompaniesService, CompanyDeletionService],
};

export default plugin;
