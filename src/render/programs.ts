import { finishProgram, startProgram, type GL, type PendingProgram, type Program } from './gl';

export interface ProgramSource { vs: string; fs: string; uniforms: string[] }

/**
 * Graphics programs by name. Making one takes the driver up to a few seconds, most of it in the background: `warm` starts
 * it without waiting, and only using it (`get`) waits for whatever is left.
 */
export class Programs<K extends string> {
  private made = new Map<K, Program>();
  private begun = new Map<K, PendingProgram>();
  private broken = new Set<K>(); // what this device can't make
  private parallel: { COMPLETION_STATUS_KHR: number } | null | undefined;

  constructor(private gl: GL, private of: (k: K) => ProgramSource) {}

  warm(k: K): void {
    if (this.made.has(k) || this.begun.has(k) || this.broken.has(k)) return;
    const { vs, fs } = this.of(k);
    this.begun.set(k, startProgram(this.gl, vs, fs));
  }

  /** Whether a program can be used without waiting for it; starts making it if it isn't there. */
  ready(k: K): boolean {
    this.warm(k);
    const p = this.begun.get(k);
    if (!p) return true;
    if (this.parallel === undefined) this.parallel = this.gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null;
    return !this.parallel || !!this.gl.getProgramParameter(p.prog, this.parallel.COMPLETION_STATUS_KHR);
  }

  /** The program, waited for if need be. None: this device can't make it, or its graphics are lost. */
  get(k: K): Program | null {
    const had = this.made.get(k);
    if (had) return had;
    this.warm(k);
    const p = this.begun.get(k);
    if (!p) return null;
    this.begun.delete(k);
    try {
      const made = finishProgram(this.gl, p, this.of(k).uniforms);
      this.made.set(k, made);
      return made;
    } catch (e) {
      if (!this.gl.isContextLost()) { this.broken.add(k); console.error(`the ${k} program does not work here`, e); }
      return null;
    }
  }

  /** The same, for one that nothing can be shown without. */
  must(k: K): Program {
    const p = this.get(k);
    if (!p) throw new Error(`the ${k} program does not work here`);
    return p;
  }

  dispose(): void {
    const { gl } = this;
    for (const { prog } of this.made.values()) gl.deleteProgram(prog);
    for (const { prog, v, f } of this.begun.values()) { gl.deleteShader(v); gl.deleteShader(f); gl.deleteProgram(prog); }
    this.made.clear();
    this.begun.clear();
  }
}
