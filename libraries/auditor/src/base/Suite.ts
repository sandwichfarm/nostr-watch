import { EventEmitter } from "tseep";

import type { UniversalWebSocket as WebSocket } from '@nostrwatch/websocket';
import { SchemaValidator } from "./SchemaValidator.js";
import { SuiteResulter } from "./Resulter.js";
import { type ISuiteTest, type ISuiteTestResult } from "./SuiteTest.js";

import { capitalize, truncate } from '#utils/string.js';
import { Expect } from './Expect.js';
import type { INip01RelayMessage } from '#src/nips/Nip01/interfaces/INip01RelayMessage.js';

import Logger from './Logger.js';
import { SuiteState } from './SuiteState.js';
import { Ingestor } from './Ingestor.js';
import { Sampler } from './Sampler.js';
import chalk from 'chalk';
import { messageKey } from '#src/utils/nostr.js';

import { Emitter } from '#base/Emitter.js';

import { suiteTests } from '#src/nips/suite-test-manifest.js';

export type ISuiteSampleData = Record<string, any>;

export type INipTesterCodes = Record<string, boolean | null>

export type GenericJson = Record<string, any>

export type DynamicallyImportedNipTests = Record<string, new (suite: Suite) => ISuiteTest >

export type QualifyingMessageHandler<T> = (msg: T) => boolean;
export type MessageHandler<T> = (msg: T) => void;

export interface ISuiteResult {
  pass: boolean;
  reason: string;
  tests: Record<string, ISuiteTestResult>;
  data: Record<string, any> | null; 
  messages: MessagesMapType;
  skipped?: boolean;
  incomplete?: boolean;
}

export const defaultSuiteResult: ISuiteResult = {
  pass: false,
  reason: "",
  tests: {},
  data: null,
  messages: new Map()
}

type MessagesMapType = Map<string, INip01RelayMessage[]>

export type ISuiteCodeTypes = 'behavior' | 'json' | 'message';

export interface ISuite {
  readonly slug: string;
  readonly messageValidators: Record<string, SchemaValidator<any>>;
  readonly jsonValidators: Record<string, SchemaValidator<any>>;
  // readonly jsons: string[];
  // readonly behaviors: string[];
  readonly requires: string[];
  readonly doNotStoreMessageTypes: string[];

  pretest: boolean;
  testKey: string;  
  data: any;
  state: SuiteState;

  setup(): Promise<void>;
  ready(): Promise<void>;
  reset(): void;  
  test(): Promise<ISuiteResult>;

  registerIngestors(testSlug: string, ingestors: Ingestor[]): void;
  registerIngestor(testSlug: string, ingestor: Ingestor): void;
  // logCode(type: 'behavior' | 'json' | 'message', code: string, result: boolean): void;
  // getCode(type: 'behavior' | 'json' | 'message', code: string): boolean | null | undefined;  
  setupHandlers(): void;
  validateJson(key: string, json: GenericJson): void;

  // collectCodes(): Partial<ISuiteTestResult>;
  
  readonly socket: WebSocket;
}

export abstract class Suite implements ISuite {
  protected testsDirectory: string;
  public abstract get slug(): string;

  readonly doNotStoreMessageTypes: string[] = ['EVENT'];
  private expect: Expect;
  private _state: SuiteState = new SuiteState();
  private logger: Logger = new Logger('@nostrwatch/auditor:Suite', {
    showTimer: false,
    showNamespace: false,
    level: 'debug'
  });
  private _sampler: Sampler;
  
  protected _socket: WebSocket;
  protected signal: EventEmitter = new EventEmitter();
  protected result: ISuiteResult = structuredClone(defaultSuiteResult);
  protected resulter: SuiteResulter = new SuiteResulter(defaultSuiteResult);

  readonly messageValidators: Record<string, SchemaValidator<any>> = {};
  readonly jsonValidators: Record<string, SchemaValidator<any>> = {};
  
  protected tests: string[] = [];
  protected testers: Record<string, ISuiteTest> = {};
  protected _ready: boolean = false;
  protected totalEvents: number = 0;
  readonly requires: string[] = ['websocket'];

  protected _messages: MessagesMapType = new Map();
  testKey: string = "unset";
  pretest: boolean = false;
  data: any = {};


  constructor(socket: WebSocket, metaUrl: string) {
    this._socket = socket;
    this.logger.registerLogger('notice', 'info', chalk.gray.italic);
    this.signal.once("SUITE:READY", () => { this._ready = true });
    this.setup()
  }

  set socket(socket: WebSocket) {
    this._socket = socket;
  }

  get socket(): WebSocket {
    return this._socket;
  }

  get messages(): MessagesMapType {  
    return this._messages;
  }

  set messages(messages: MessagesMapType) {
    this._messages = messages;
  }

  get state(): SuiteState {
    return this._state;
  }

  get sampler(): Sampler {
    return this._sampler;
  }

  private set sampler(sampler: Sampler) {
    this._sampler = sampler;
  }

  get ingestors(): Ingestor[] {
    return this.sampler.ingestors
  }

  async setup(){
    this.expect = new Expect();
    const importFn = suiteTests?.[this.slug];
    if(importFn) {
      const tests: DynamicallyImportedNipTests = await importFn()
      for (const [key, cl] of Object.entries(tests)) {
        this.testers[key] = new cl(this);
      }
    }
    this.signal.emit('SUITE:READY');
  }

  public async ready() {
    while(!this._ready) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }

  reset(){
    this.resetKey();
    // this.resetCodes();
  }

  private resetKey(){
    this.testKey = "unset";
  }

  registerIngestors(testSlug: string, ingestors: Ingestor[]) {
    if(ingestors) {
      ingestors.forEach(ingestor => {
        this.registerIngestor(testSlug, ingestor)
      });
    }
  }

  registerIngestor(testSlug: string, ingestor: Ingestor) {  
    if(!this?.sampler)
      this.initSampler();
    ingestor.belongsTo = testSlug;
    this.sampler.registerIngestor(ingestor);
  }

  private initSampler(){
    if(this.socket === undefined) throw new Error('socket of Suite must be set');
    this.sampler = new Sampler(this.socket);
  }

  private toilet(){
    const poops: ISuiteSampleData = {};
    for(const ingestor of this.ingestors) {
      const testKey = ingestor.parent;
      poops[testKey] = ingestor.poop();
    }
    this.state.set<ISuiteSampleData>('samples', poops); 
    Emitter.emit('auditor.suite:samples', this.slug, poops);
  }

  public async test(): Promise<ISuiteResult> {
    this.logger.info(`BEGIN: ${this.slug} Suite`, 1);
    
    await this.ready();
    if(this?.sampler?.samplable) {
      await this.sampler.sample();
      this.toilet();

      // Sample-dependent tests decide whether their own prerequisites are available.
    }

    for(const test of Object.entries(this.testers)) {
      const [testName, suiteTest] = test;
      Emitter.emit('auditor.suite.test:start', this.slug, testName);
      await suiteTest.run();
      const results = suiteTest.resulter.result;
      Emitter.emit('auditor.suite.test:finish', this.slug, results);
      this.resulter.set('tests', testName, results);
      if(suiteTest?.data !== null) {
        this.resulter.set('data', { ...this.resulter.result.data, [testName]: suiteTest.data });
      }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    this.resulter.set('pass', this.evaluate()); 
    this.resulter.set('messages', this.messages); 
    this.beforeResults();
    return this.resulter.result
  }

  protected beforeResults() {}

  evaluate() {
    const tests = Object.values(this.resulter.result.tests);
    const evaluated = tests.filter(test => !(test.skipped.length > 0 && test.failed.length === 0));
    const skipped = tests.length > 0 && evaluated.length === 0;
    this.resulter.set('skipped', skipped);
    this.resulter.set('incomplete', tests.some(test => test.skipped.length > 0));
    this.resulter.set('reason', skipped ? 'Skipped: no checks could be evaluated' : '');
    return evaluated.length > 0 && evaluated.every(test => test.pass);
  }

  setupHandlers(): void {
    this.socket.off('message')
    this.socket.on('message', this.handleMessage.bind(this));
  }

  protected validateMessage(message: INip01RelayMessage): void {
    const key = message?.[0] ?? "unset"
    const isValid = this?.messageValidators?.[key]?.validate(message)
    this.expect.message.toBeOk(isValid, `message ${key} is valid: ${truncate(JSON.stringify(message))}`);
  }

  validateJson(key: string, json: GenericJson) {
    key = key.toUpperCase();
    const isValid = this?.jsonValidators?.[key]?.validate(json);
    this.expect.json.toBeOk(isValid, `json ${key} is valid`);
  }

  private handlerSuffix(key: string): string {
    return key
      .split(/[^a-zA-Z0-9]+/g)
      .filter(Boolean)
      .map((part) => capitalize(part))
      .join("");
  }

  /** A throw here would surface as an uncaught error of the socket and end the whole audit, so it ends only the test. */
  protected handleMessage(message: { data: any }): void {
    try {
      this.dispatchMessage(message);
    } catch (error) {
      this.testers[this.testKey]?.fail(`Test failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private dispatchMessage({ data }: { data: any }): void {
    const message: INip01RelayMessage = JSON.parse(data);
    const key = message[0];
    const suffix = this.handlerSuffix(key);

    const testInstance = this?.testers?.[this.testKey] as ISuiteTest;

    this.validateMessage(message);

    const messageArr = this.messages.get(key) ?? [];
    this.messages.set(key, [...messageArr, message]);

    if(key == 'NOTICE') {
      this.logger.custom('notice', message[1], 3);
    }

    if(key == 'EVENT'){
      this.logger.custom('notice', `pushing event ${message[2].id}`);
      testInstance.addEvent(message[2]);
    }

    let suiteHandler = (this[`onMessage${suffix}` as keyof typeof this] as unknown as MessageHandler<any>)
    if (suiteHandler) {
      suiteHandler = suiteHandler.bind(this);
      suiteHandler(message as any);
    }
    
    let qualifiedTestHandler = (testInstance?.[`_onMessage${suffix}` as keyof typeof testInstance] as QualifyingMessageHandler<any>)
    let resume: boolean = true;
    if (qualifiedTestHandler) {
      qualifiedTestHandler = qualifiedTestHandler.bind(testInstance);
      resume = qualifiedTestHandler(message as any);
    }

    if(resume) {
      if(this.testKey === 'unset') return 
      const testHandler = (testInstance?.[`onMessage${suffix}` as keyof typeof testInstance] as MessageHandler<any>)?.bind(testInstance);
      if (testHandler) {
        testHandler(message as any);
      }
    }
  }

  protected _calculateFilePath(metaUrl: string): string {
    return new URL(`./nips/${this.slug}/tests/index.js`, metaUrl).href;
  }
}
