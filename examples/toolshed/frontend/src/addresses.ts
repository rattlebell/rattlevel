export const SHEDS_ADDRESS = '/sheds';

export const buildShedAddress = (shed: number): string => {
  return `${SHEDS_ADDRESS}/${shed}`;
};

export const buildToolsAddress = (shed: number): string => {
  return `${buildShedAddress(shed)}/tools`;
};

export const buildToolAddress = (shed: number, tool: number): string => {
  return `${buildToolsAddress(shed)}/${tool}`;
};

export const buildLoansAddress = (shed: number, tool: number): string => {
  return `${buildToolAddress(shed, tool)}/loans`;
};
