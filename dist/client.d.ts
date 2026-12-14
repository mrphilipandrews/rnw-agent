export type Selector = {
    id?: string;
    name?: string;
    role?: string;
};
export type Wait = Selector & {
    timeoutMs: number;
    gone?: boolean;
};
export type AppPackage = {
    family: string;
    installLocation: string;
};
export type Child = {
    name: string;
    pid: number;
    exe: string;
};
export type Client = {
    check: () => void;
    launch: () => Promise<string>;
    stop: () => Promise<string>;
    describe: (root?: Selector) => Promise<string>;
    screenshot: () => Promise<{
        file: string;
        png: Uint8Array;
        width: number;
        height: number;
    }>;
    tap: (selector: Selector) => Promise<string>;
    fill: (input: Selector & {
        text: string;
    }) => Promise<string>;
    keyboard: (keys: string[]) => Promise<string>;
    awaitElement: (wait: Wait) => Promise<string>;
    startRecording: (file?: string) => Promise<string>;
    stopRecording: () => Promise<{
        file: string;
        seconds: number;
    }>;
};
export declare const appPackages: (packageName: string) => AppPackage[];
export declare const stopApp: (installLocation: string) => string;
export declare const listening: (port: number) => boolean;
export declare const addChild: (child: Child) => void;
export declare const stopChild: (child: Child) => void;
export declare const lockOwnerEnv: () => Record<string, string>;
export declare const cleanup: () => Child[];
export declare const connect: ({ cwd, configPath }?: {
    cwd?: string;
    configPath?: string;
}) => Client;
