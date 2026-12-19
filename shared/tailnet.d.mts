export declare const bareAddress: (address: string | undefined | null) => string;
export declare function inTailscaleRange(address: string | undefined | null): boolean;
export declare function isTailnetName(host: string | undefined | null): boolean;
export declare function isNodeName(host: string | undefined | null): boolean;
export declare const isTailnetHost: (host: string | undefined | null) => boolean;
export declare function tailnetSuffix(host: string | undefined | null): string | null;
export declare function sameTailnet(hostOrSuffixA: string | undefined | null, hostOrSuffixB: string | undefined | null): boolean;
