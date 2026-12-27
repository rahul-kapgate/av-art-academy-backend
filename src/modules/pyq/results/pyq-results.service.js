import { createPracticeResultsService } from "../../practice-results/practice-results.service.js";
export const createPyqResultsService=(database,options={})=>createPracticeResultsService(database,{...options,kind:"pyq"});
export const pyqResultsService=createPyqResultsService();
