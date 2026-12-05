import * as THREE from 'three';
import type { Ocean } from './ocean';
import type { GameAudio } from './audio';
import type { ParticleField } from './particles';
import { buildAttackHeli } from './craft';
import type { Shell } from './combat';
import type { CombatSystem } from './combat';

type Kind = 'info' | 'warn' | 'danger' | 'good';

export interface AircraftHost {
  ocean: Ocean;
  world: THREE.Group;
  audio: GameAudio;
  pos: THREE.Vector2;
  heading: number;
  speed: number;
  env: number;
  spray: ParticleField;
  debris: ParticleField;
  hurt(hull: number, cargo: number, shake: number): void;
  toast(text: string, kind: Kind): void;
  banner(title: string, sub: string, kind: Kind): void;
  popup(text: string, kind: Kind): void;
  say(trigger: string): void;
  addBonus(amount: number, label: string): void;
  reward(): number;
  blast(x: number, z: number, radius: number, intensity?: number): void;
  combatShells: Shell[];
  combat: CombatSystem;
}

interface AttackHeli {
  obj: THREE.Group;
  rotor: THREE.Group;
  tail: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  heading: number;
  state: 'approach' | 'strafe' | 'orbit' | 'retreat';
  targetPos: THREE.Vector2;
  fireCd: number;
  rocketCd: number;
  health: number;
  maxHealth: number;
  strafeTimer: number;
  orbitAngle: number;
  orbitRadius: number;
  spawnTime: number;
}

export class EnemyAircraftSystem {
  helis: AttackHeli[] = [];
  private host: AircraftHost;
  private spawnTimer = 0;
  private nextSpawnTime = 0;
  private maxActive = 2;
  private waveCount = 0;

  constructor(host: AircraftHost) {
    this.host = host;
  }

  reset(enabled: boolean) {
    for (const h of this.helis) {
      this.host.world.remove(h.obj);
    }
    this.helis = [];
    this.spawnTimer = 0;
    this.nextSpawnTime = enabled ? 60 + Math.random() * 60 : 9999;
    this.maxActive = 2;
    this.waveCount = 0;
  }

  /** Force spawn an attack wave (for scripted events) */
  spawnWave(count: number) {
    for (let i = 0; i < count; i++) {
      this.spawnHeli();
    }
    this.waveCount++;
    this.host.banner('HOSTILE AIRCRAFT INBOUND', `Attack helicopters approaching — engage with CIWS or missiles`, 'danger');
    this.host.audio.alarm();
  }

  private spawnHeli() {
    if (this.helis.length >= this.maxActive) return;
    
    const h = this.host;
    const fx = Math.cos(h.heading);
    const fy = Math.sin(h.heading);
    const rx = -fy;
    const rz = fx;
    
    /* Spawn ahead and to the side */
    const side = Math.random() < 0.5 ? 1 : -1;
    const ahead = 2500 + Math.random() * 1500;
    const abeam = 800 + Math.random() * 600;
    const spawnX = h.pos.x + fx * ahead + rx * side * abeam;
    const spawnZ = h.pos.y + fy * ahead + rz * side * abeam;
    const spawnY = 80 + Math.random() * 40;
    
    const model = buildAttackHeli();
    model.group.position.set(spawnX, spawnY, spawnZ);
    h.world.add(model.group);
    
    const heli: AttackHeli = {
      obj: model.group,
      rotor: model.rotor,
      tail: model.tail,
      pos: new THREE.Vector3(spawnX, spawnY, spawnZ),
      vel: new THREE.Vector3(-fx * 40, 0, -fy * 40),
      heading: h.heading + Math.PI + (Math.random() - 0.5) * 0.3,
      state: 'approach',
      targetPos: new THREE.Vector2(h.pos.x, h.pos.y),
      fireCd: 1 + Math.random() * 2,
      rocketCd: 8 + Math.random() * 6,
      health: 180,
      maxHealth: 180,
      strafeTimer: 0,
      orbitAngle: 0,
      orbitRadius: 300 + Math.random() * 200,
      spawnTime: 0,
    };
    
    this.helis.push(heli);
  }

  update(dt: number) {
    const h = this.host;
    const fx = Math.cos(h.heading);
    const fy = Math.sin(h.heading);
    
    this.spawnTimer += dt;
    
    /* Periodic spawn waves based on mission progress and threat level */
    if (this.spawnTimer >= this.nextSpawnTime && this.helis.length < this.maxActive) {
      if (h.env < 0.7 && Math.random() < 0.3) {
        this.spawnHeli();
        this.nextSpawnTime = 90 + Math.random() * 120;
      } else {
        this.nextSpawnTime = 30 + Math.random() * 60;
      }
      this.spawnTimer = 0;
    }
    
    for (let i = this.helis.length - 1; i >= 0; i--) {
      const heli = this.helis[i];
      heli.spawnTime += dt;
      
      const dx = h.pos.x - heli.pos.x;
      const dz = h.pos.y - heli.pos.z;
      const dist = Math.hypot(dx, dz);
      const dist3D = Math.hypot(dx, h.pos.y - heli.pos.y, dz);
      
      /* Update target position with lead */
      heli.targetPos.set(h.pos.x + fx * h.speed * 1.5, h.pos.y + fy * h.speed * 1.5);
      
      /* State machine */
      if (heli.state === 'approach') {
        /* Fly toward the ship */
        const targetHeading = Math.atan2(dz, dx);
        heli.heading += wrap(targetHeading - heli.heading) * Math.min(1, dt * 0.8);
        
        const targetSpeed = 55;
        heli.vel.x += (Math.cos(heli.heading) * targetSpeed - heli.vel.x) * Math.min(1, dt * 1.5);
        heli.vel.z += (Math.sin(heli.heading) * targetSpeed - heli.vel.z) * Math.min(1, dt * 1.5);
        heli.vel.y += (60 - heli.pos.y) * dt * 0.5;
        
        /* Transition to strafe when close */
        if (dist < 600 && heli.spawnTime > 5) {
          heli.state = 'strafe';
          heli.strafeTimer = 4 + Math.random() * 3;
          heli.orbitAngle = Math.atan2(dz, dx);
          heli.orbitRadius = 400 + Math.random() * 200;
        }
      } else if (heli.state === 'strafe') {
        heli.strafeTimer -= dt;
        /* Orbit around the ship while strafing */
        heli.orbitAngle += dt * 0.4;
        const orbitX = h.pos.x + Math.cos(heli.orbitAngle) * heli.orbitRadius;
        const orbitZ = h.pos.y + Math.sin(heli.orbitAngle) * heli.orbitRadius;
        
        const dx2 = orbitX - heli.pos.x;
        const dz2 = orbitZ - heli.pos.z;
        const orbitHeading = Math.atan2(dz2, dx2);
        heli.heading += wrap(orbitHeading - heli.heading) * Math.min(1, dt * 1.2);
        
        const strafeSpeed = 65;
        heli.vel.x += (Math.cos(heli.heading) * strafeSpeed - heli.vel.x) * Math.min(1, dt * 2);
        heli.vel.z += (Math.sin(heli.heading) * strafeSpeed - heli.vel.z) * Math.min(1, dt * 2);
        heli.vel.y += (50 - heli.pos.y) * dt * 0.8;
        
        /* Fire guns during strafe */
        heli.fireCd -= dt;
        if (heli.fireCd <= 0 && dist3D < 500) {
          heli.fireCd = 0.15 + Math.random() * 0.1;
          this.fireHeliGuns(heli);
        }
        
        /* Fire rockets occasionally */
        heli.rocketCd -= dt;
        if (heli.rocketCd <= 0 && dist < 450 && dist3D < 500) {
          heli.rocketCd = 6 + Math.random() * 4;
          this.fireHeliRockets(heli);
        }
        
        if (heli.strafeTimer <= 0) {
          heli.state = 'orbit';
          heli.orbitRadius += 150;
        }
      } else if (heli.state === 'orbit') {
        /* Wide orbit, looking for another strafe run */
        heli.orbitAngle += dt * 0.15;
        const orbitX = h.pos.x + Math.cos(heli.orbitAngle) * heli.orbitRadius;
        const orbitZ = h.pos.y + Math.sin(heli.orbitAngle) * heli.orbitRadius;
        
        const dx2 = orbitX - heli.pos.x;
        const dz2 = orbitZ - heli.pos.z;
        const orbitHeading = Math.atan2(dz2, dx2);
        heli.heading += wrap(orbitHeading - heli.heading) * Math.min(1, dt * 0.6);
        
        const orbitSpeed = 45;
        heli.vel.x += (Math.cos(heli.heading) * orbitSpeed - heli.vel.x) * Math.min(1, dt * 1);
        heli.vel.z += (Math.sin(heli.heading) * orbitSpeed - heli.vel.z) * Math.min(1, dt * 1);
        heli.vel.y += (70 - heli.pos.y) * dt * 0.5;
        
        /* Chance to start another strafe */
        if (heli.spawnTime > 20 && Math.random() < dt * 0.05) {
          heli.state = 'strafe';
          heli.strafeTimer = 3 + Math.random() * 2;
          heli.orbitRadius = Math.max(300, heli.orbitRadius - 100);
        }
        
        /* Retreat if heavily damaged or very long time */
        if (heli.health < heli.maxHealth * 0.3 || heli.spawnTime > 120) {
          heli.state = 'retreat';
        }
      } else if (heli.state === 'retreat') {
        /* Fly away */
        const awayHeading = Math.atan2(heli.pos.z - h.pos.y, heli.pos.x - h.pos.x);
        heli.heading += wrap(awayHeading - heli.heading) * Math.min(1, dt * 0.5);
        const retreatSpeed = 70;
        heli.vel.x += (Math.cos(heli.heading) * retreatSpeed - heli.vel.x) * Math.min(1, dt * 1);
        heli.vel.z += (Math.sin(heli.heading) * retreatSpeed - heli.vel.z) * Math.min(1, dt * 1);
        heli.vel.y += (150 - heli.pos.y) * dt * 0.3;
        
        if (dist > 4000 || heli.pos.y > 200) {
          h.world.remove(heli.obj);
          this.helis.splice(i, 1);
          continue;
        }
      }
      
      /* Integrate position */
      heli.pos.addScaledVector(heli.vel, dt);
      heli.obj.position.copy(heli.pos);
      heli.obj.rotation.y = -heli.heading;
      
      /* Rotor animation */
      heli.rotor.rotation.y += dt * 45;
      heli.tail.rotation.z += dt * 75;
      
      /* Bank into turns */
      const velHeading = Math.atan2(heli.vel.z, heli.vel.x);
      const bank = wrap(velHeading - heli.heading) * 0.4;
      heli.obj.rotation.z = THREE.MathUtils.clamp(bank, -0.5, 0.5);
      heli.obj.rotation.x = Math.sin(heli.spawnTime * 2) * 0.03;
      
      /* Check for damage from player fire */
      this.checkDamage(heli, dt);
      
      /* Remove dead helis */
      if (heli.health <= 0) {
        this.destroyHeli(heli);
        this.helis.splice(i, 1);
        continue;
      }
    }
  }
  
  private fireHeliGuns(heli: AttackHeli) {
    const h = this.host;
    const fx = Math.cos(heli.heading);
    const fy = Math.sin(heli.heading);
    const mx = heli.pos.x + fx * 4;
    const mz = heli.pos.z + fy * 4;
    const my = heli.pos.y - 1;
    
    /* Muzzle flash */
    h.debris.spawn(mx, my, mz, 0, 0.5, 0, 0.08, 3, 1);
    
    /* Tracer rounds toward player */
    const dx = h.pos.x - heli.pos.x;
    const dz = h.pos.y - heli.pos.z;
    const dist = Math.hypot(dx, dz);
    const lead = dist / 300;
    const tx = h.pos.x + fx * h.speed * lead + (Math.random() - 0.5) * 30;
    const tz = h.pos.y + fy * h.speed * lead + (Math.random() - 0.5) * 30;
    
    const flat = Math.max(1, Math.hypot(tx - mx, tz - mz));
    const g = 2;
    const tF = Math.max(0.3, flat / 400);
    
    /* Add enemy shell to combat system */
    if (h.combatShells.length < 200) {
      h.combat.shellsPublic.push({
        x: mx,
        y: my,
        z: mz,
        vx: (tx - mx) / tF,
        vy: 0.5 * g * tF + (Math.random() - 0.5) * 10,
        vz: (tz - mz) / tF,
        life: 0,
        maxLife: tF * 1.3,
        gravity: g,
        damage: 3.5,
        shoreDamage: 0,
        targetKey: null,
        kind: 'cannon',
        enemy: true,
      });
    }
    
    /* Audio */
    const dist3D = Math.hypot(dx, heli.pos.y - h.pos.y, dz);
    h.audio.gun(Math.max(0.2, 1 - dist3D / 800));
  }
  
  private fireHeliRockets(heli: AttackHeli) {
    const h = this.host;
    const fx = Math.cos(heli.heading);
    const fy = Math.sin(heli.heading);
    const mx = heli.pos.x + fx * 3;
    const mz = heli.pos.z + fy * 3;
    const my = heli.pos.y - 1;
    
    /* Launch 2-4 rockets in a salvo */
    const count = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < count; i++) {
      setTimeout(() => {
        const spread = (Math.random() - 0.5) * 0.3;
        const rx = Math.cos(heli.heading + spread);
        const rz = Math.sin(heli.heading + spread);
        
        h.combat.shellsPublic.push({
          x: mx,
          y: my,
          z: mz,
          vx: rx * 180,
          vy: (Math.random() - 0.5) * 10,
          vz: rz * 180,
          life: 0,
          maxLife: 8,
          gravity: 3,
          damage: 25,
          shoreDamage: 20,
          targetKey: null,
          kind: 'missile',
          enemy: true,
        });
        
        /* Rocket launch effect */
        h.debris.spawn(mx, my, mz, rx * 20, 5, rz * 20, 1.5, 4, 1);
        h.spray.spawn(mx, my, mz, rx * 10, 3, rz * 10, 1, 3, 0.8);
      }, i * 150);
    }
    
    h.audio.missile?.();
  }
  
  private checkDamage(heli: AttackHeli, _dt: number) {
    const h = this.host;
    const shells = h.combatShells;
    
    for (const shell of shells) {
      if (shell.enemy) continue;
      const dist = Math.hypot(shell.x - heli.pos.x, shell.z - heli.pos.z);
      const distY = Math.abs(shell.y - heli.pos.y);
      if (dist < 18 && distY < 15 && shell.life > 0.1) {
        const dmg = shell.damage * (shell.kind === 'missile' ? 2 : 1);
        heli.health -= dmg;
        
        /* Hit effect */
        h.debris.spawn(
          shell.x, shell.y, shell.z,
          (Math.random() - 0.5) * 10, 5 + Math.random() * 10, (Math.random() - 0.5) * 10,
          0.5, 2, 1
        );
        h.spray.spawn(shell.x, shell.y, shell.z, 0, 8, 0, 0.5, 2, 0.7);
        h.audio.impact(0.5);
        
        /* Remove the shell */
        shell.life = shell.maxLife;
      }
    }
    
    /* Also check for bomb hits */
    for (const shell of shells) {
      if (shell.enemy || shell.kind !== 'bomb') continue;
      const dist = Math.hypot(shell.x - heli.pos.x, shell.z - heli.pos.z);
      if (dist < 25 && shell.y <= heli.pos.y + 5 && shell.y >= heli.pos.y - 5) {
        heli.health -= shell.damage * 1.5;
        h.blast(shell.x, shell.z, 30, 1.5);
        shell.life = shell.maxLife;
      }
    }
  }
  
  private destroyHeli(heli: AttackHeli) {
    const h = this.host;
    
    /* Large explosion */
    for (let k = 0; k < 40; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = 6 + Math.random() * 18;
      h.debris.spawn(
        heli.pos.x + Math.cos(a) * r, 
        heli.pos.y + 2 + Math.random() * 8, 
        heli.pos.z + Math.sin(a) * r,
        Math.cos(a) * (25 + r), 
        15 + Math.random() * 25, 
        Math.sin(a) * (25 + r),
        2.5, 4, 1
      );
    }
    for (let k = 0; k < 20; k++) {
      h.spray.spawn(
        heli.pos.x + (Math.random() - 0.5) * 30, 
        heli.pos.y + 2, 
        heli.pos.z + (Math.random() - 0.5) * 30,
        0, 12 + Math.random() * 18, 0,
        1.5, 4, 0.9
      );
    }
    
    h.blast(heli.pos.x, heli.pos.z, 35, 2.0);
    h.audio.explosion?.(1.5);
    h.popup('ATTACK HELICOPTER DESTROYED', 'good');
    h.addBonus(Math.round(h.reward() * 0.03), 'ATTACK HELI DESTROYED');
    h.say('kill');
    
    h.world.remove(heli.obj);
  }

  /** Get markers for HUD */
  markers(): { id: string; type: 'aircraft'; x: number; y: number; z: number; label: string }[] {
    return this.helis.map((heli, i) => ({
      id: `heli${i}`,
      type: 'aircraft' as const,
      x: heli.pos.x,
      y: heli.pos.y,
      z: heli.pos.z,
      label: `ATTACK HELO ${Math.round(heli.health / heli.maxHealth * 100)}%`,
    }));
  }

  contacts(): { x: number; z: number; type: 'aircraft' }[] {
    return this.helis.map(heli => ({
      x: heli.pos.x,
      z: heli.pos.z,
      type: 'aircraft' as const,
    }));
  }
}

function wrap(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}