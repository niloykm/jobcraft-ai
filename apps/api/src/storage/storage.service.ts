import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { Injectable } from '@nestjs/common';
import type {
  ApplicationPacket,
  CandidateProfile,
  ParsedJobPost,
} from '@jobcraft/shared';

interface StoreData {
  profile: CandidateProfile | null;
  jobs: ParsedJobPost[];
  applications: ApplicationPacket[];
}

const DEFAULT_STORE: StoreData = {
  profile: null,
  jobs: [],
  applications: [],
};

@Injectable()
export class StorageService {
  private readonly storePath: string;

  constructor() {
    this.storePath = resolve(__dirname, '..', '..', 'data', 'store.json');
    this.ensureStore();
  }

  private ensureStore(): void {
    const dir = dirname(this.storePath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    if (!existsSync(this.storePath)) {
      writeFileSync(this.storePath, JSON.stringify(DEFAULT_STORE, null, 2), 'utf8');
    }
  }

  private readStore(): StoreData {
    this.ensureStore();
    try {
      const raw = readFileSync(this.storePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      return {
        profile: parsed.profile ?? null,
        jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
        applications: Array.isArray(parsed.applications)
          ? parsed.applications
          : [],
      };
    } catch {
      return { ...DEFAULT_STORE };
    }
  }

  private writeStore(data: StoreData): void {
    this.ensureStore();
    writeFileSync(this.storePath, JSON.stringify(data, null, 2), 'utf8');
  }

  getProfile(): CandidateProfile | null {
    return this.readStore().profile;
  }

  saveProfile(profile: CandidateProfile): CandidateProfile {
    const store = this.readStore();
    store.profile = profile;
    this.writeStore(store);
    return profile;
  }

  clearProfile(): void {
    const store = this.readStore();
    store.profile = null;
    this.writeStore(store);
  }

  getJobs(): ParsedJobPost[] {
    return this.readStore().jobs;
  }

  getJobById(id: string): ParsedJobPost | undefined {
    return this.readStore().jobs.find((job) => job.id === id);
  }

  saveJob(job: ParsedJobPost): ParsedJobPost {
    const store = this.readStore();
    store.jobs = [job, ...store.jobs.filter((item) => item.id !== job.id)].slice(
      0,
      40
    );
    this.writeStore(store);
    return job;
  }

  deleteJob(id: string): boolean {
    const store = this.readStore();
    const next = store.jobs.filter((item) => item.id !== id);
    if (next.length === store.jobs.length) return false;
    store.jobs = next;
    this.writeStore(store);
    return true;
  }

  getApplications(): ApplicationPacket[] {
    return this.readStore().applications;
  }

  getApplicationById(id: string): ApplicationPacket | undefined {
    return this.readStore().applications.find((app) => app.id === id);
  }

  saveApplication(packet: ApplicationPacket): ApplicationPacket {
    const store = this.readStore();
    store.applications = [
      packet,
      ...store.applications.filter((item) => item.id !== packet.id),
    ].slice(0, 50);
    this.writeStore(store);
    return packet;
  }

  deleteApplication(id: string): boolean {
    const store = this.readStore();
    const next = store.applications.filter((item) => item.id !== id);
    if (next.length === store.applications.length) return false;
    store.applications = next;
    this.writeStore(store);
    return true;
  }
}
