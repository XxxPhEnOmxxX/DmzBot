// What a server may say when it refuses: a signed address beside a password, a key and a token, all made up.
export const SIGNATURE = "Synthetic%2FValue9";
export const REFUSED_VALUES = ["hunter2-synthetic", "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123", "synthetic-bearer-value-42"];
export const REFUSED = `403 from https://files.example/a.csv?expires=60&signature=${SIGNATURE} password=${REFUSED_VALUES[0]} ${REFUSED_VALUES[1]} Authorization: Bearer ${REFUSED_VALUES[2]}`;
