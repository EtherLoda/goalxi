// Re-export from shared database library
export {
  NAME_DATABASE,
  generateChinesePlayerName,
  getNationalityCodes,
  getRandomNameByNationality,
  getRandomNationality,
  resolveGeneratedPlayerName,
} from '@goalxi/database';
export type {
  GeneratedChineseName,
  GeneratedPlayerName,
  GenerateNameOptions,
} from '@goalxi/database';
