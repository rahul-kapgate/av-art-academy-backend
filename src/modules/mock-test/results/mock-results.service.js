import { createPracticeResultsService } from "../../practice-results/practice-results.service.js";
export const createMockResultsService=(database,options={})=>createPracticeResultsService(database,{...options,kind:"mock"});
export const mockResultsService=createMockResultsService();
