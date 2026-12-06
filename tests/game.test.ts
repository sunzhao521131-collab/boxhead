import { describe, expect, it } from 'vitest';
import {
  BARREL_BLAST_RADIUS, BARREL_PLAYER_DAMAGE, FIXED_STEP, Game, MEDKIT_HEAL, PICKUP_RADIUS,
  PUNCH_COOLDOWN, PUNCH_IMPACT, PUNCH_RANGE, WEAPON_ORDER, type Enemy,
} from '../src/game';
import { LEVELS } from '../src/level';

const openMap = ['.......', '.......', '.......'];
const enemy = (id: number, x: number, y: number): Enemy => ({
  id, position: { x, y }, speed: 0, targetId: null, moving: false,
});

describe('空手和手枪拾取', () => {
  it('拳击限制距离与冷却，命中沿用击杀计分', () => {
    const game = new Game({ map: openMap });
    const p = game.state.players[0];
    p.position = { x: 3.5, y: 1.5 };
    game.state.enemies = [enemy(1, p.position.x + PUNCH_RANGE + 0.01, 1.5)];
    game.update(FIXED_STEP, [{ fire: true }]);
    expect(game.state.kills).toBe(0);
    expect(p.fireCooldown).toBe(PUNCH_COOLDOWN);
    expect(p.punchAim).toEqual({ x: 1, y: 0 });
    expect(game.drainEvents()).toEqual([{ type: 'punchSwing', playerId: 1, position: { x: 3.5, y: 1.5 }, facing: { x: 1, y: 0 } }]);
    // The pending punch misses while the enemy remains out of range.
    game.update(PUNCH_IMPACT + FIXED_STEP, []);
    expect(game.state.kills).toBe(0);
    expect(game.drainEvents()).toEqual([]);
    game.state.enemies[0].position.x = p.position.x + PUNCH_RANGE;
    p.fireCooldown = 0;
    game.update(FIXED_STEP, [{ fire: true }]);
    expect(p.punchAim).toEqual({ x: 1, y: 0 });
    game.update(PUNCH_IMPACT + FIXED_STEP, []);
    expect(game.state.score).toBe(20);
    expect(p.kills).toBe(1);
    expect(game.drainEvents()).toMatchObject([{ type: 'punchSwing', playerId: 1, facing: { x: 1, y: 0 } }, { type: 'punch', playerId: 1, enemyId: 1 }, { type: 'blood', enemyId: 1 }]);
  });

  it('无敌人时挥拳事件使用出手时的位置和朝向，持续按键受冷却限制', () => {
    const game = new Game({ map: openMap });
    const p = game.state.players[0];
    game.update(FIXED_STEP, [{ moveY: -1, fire: true }]);
    const position = { ...p.position };
    const events = game.drainEvents();
    expect(events).toEqual([{ type: 'punchSwing', playerId: 1, position, facing: { x: 0, y: -1 } }]);
    game.update(PUNCH_COOLDOWN - FIXED_STEP, [{ fire: true }]);
    expect(game.drainEvents()).toEqual([]);
    game.update(FIXED_STEP, [{ fire: true }]);
    expect(game.drainEvents()).toEqual([{ type: 'punchSwing', playerId: 1, position, facing: { x: 0, y: -1 } }]);
    p.position.x += 1; p.facing.y = 1;
    expect(events[0]).toEqual({ type: 'punchSwing', playerId: 1, position, facing: { x: 0, y: -1 } });
  });

  it('拳击不能穿墙，固定步分批更新结果一致', () => {
    const make = () => {
      const game = new Game({ map: ['.....', '..W..', '.....'] });
      game.state.players[0].position = { x: 1.78, y: 1.5 };
      game.state.enemies = [enemy(1, 3.05, 1.5), enemy(2, 1.2, 1.5)];
      return game;
    };
    const aimWest = { fire: true, aimX: -1, aimY: 0 };
    const a = make(), b = make();
    a.update(1, [aimWest]);
    for (let i = 0; i < 60; i++) b.update(FIXED_STEP, [aimWest]);
    expect(a.state).toEqual(b.state);
    expect(a.drainEvents()).toEqual(b.drainEvents());
    expect(a.state.enemies.map(e => e.id)).toEqual([1]);
    // The remaining enemy is behind the wall; aiming at it must still miss.
    a.state.enemies[0].position.x = 2.2;
    a.update(PUNCH_COOLDOWN, [{ fire: true, aimX: 1, aimY: 0 }]);
    expect(a.state.enemies).toHaveLength(1);
  });

  it('双人各自拥有手枪，其他玩家不能抢拾；拾取后继续使用射击', () => {
    const game = new Game({ players: 2, map: openMap });
    const [p1, p2] = game.state.players;
    const [item1, item2] = game.state.pickups;
    expect(item1.position).not.toEqual(item2.position);
    p2.position = { ...item1.position };
    game.update(FIXED_STEP);
    expect(p2.weapon).toBe('unarmed');
    expect(game.state.pickups).toHaveLength(2);
    p1.position = { ...item1.position };
    p2.position = { ...item2.position };
    game.update(FIXED_STEP);
    expect([p1.weapon, p2.weapon]).toEqual(['pistol', 'pistol']);
    expect(game.state.pickups).toHaveLength(0);
    expect(game.drainEvents()).toEqual([
      { type: 'pickup', playerId: 1, weapon: 'pistol', position: item1.position },
      { type: 'pickup', playerId: 2, weapon: 'pistol', position: item2.position },
    ]);
    game.state.enemies = [enemy(8, 6.5, 1.5)];
    game.update(FIXED_STEP, [{ fire: true }]);
    expect(game.drainEvents()).toContainEqual(expect.objectContaining({ type: 'shot', playerId: 1 }));
    expect(game.state.bullets).toHaveLength(1);
    expect(game.state.bullets[0].velocity.x).toBeGreaterThan(0);
  });

  it('小地图可退回出生点，拾取范围外不触发，复活保留并重开重置', () => {
    const game = new Game({ players: 2, map: ['..'] });
    expect(game.state.pickups).toHaveLength(2);
    expect(game.state.pickups.map(item => item.position)).toEqual(game.state.players.map(p => p.position));
    game.update(FIXED_STEP);
    expect(game.state.players.every(p => p.weapon === 'pistol')).toBe(true);
    const p = game.state.players[0];
    p.alive = false; p.lives = 1; p.respawnIn = FIXED_STEP;
    game.update(FIXED_STEP);
    expect(p.alive).toBe(true);
    expect(p.weapon).toBe('pistol');
    const fresh = new Game({ players: 2, map: ['..'] });
    expect(fresh.state.players.every(player => player.weapon === 'unarmed')).toBe(true);
    expect(fresh.state.pickups).toHaveLength(2);
    const roomy = new Game({ map: openMap });
    const pickup = roomy.state.pickups[0];
    roomy.state.players[0].position = { x: pickup.position.x + PICKUP_RADIUS + 0.01, y: pickup.position.y };
    roomy.update(FIXED_STEP);
    expect(roomy.state.players[0].weapon).toBe('unarmed');
  });
});

describe('动作信息', () => {
  it('玩家按实际碰撞后位移标记移动，停止和死亡后清除', () => {
    const game = new Game({ map: openMap });
    const p = game.state.players[0];
    expect(p.moving).toBe(false);
    game.update(FIXED_STEP, [{ moveX: 1 }]);
    expect(p.moving).toBe(true);
    game.update(FIXED_STEP);
    expect(p.moving).toBe(false);
    p.position = { x: 0.22, y: 1.5 };
    game.update(FIXED_STEP, [{ moveX: -1 }]);
    expect(p.moving).toBe(false);
    game.update(FIXED_STEP, [{ moveX: -1, moveY: 1 }]);
    expect(p.moving).toBe(true);
    p.alive = false; p.lives = 1; p.respawnIn = 1;
    game.update(FIXED_STEP, [{ moveX: 1 }]);
    expect(p.moving).toBe(false);
  });

  it('敌人只按追踪位移标记移动，分离推挤和无目标不会触发行走', () => {
    const game = new Game({ map: openMap });
    const s = game.state;
    s.phase = 'combat';
    s.players[0].position = { x: 5.5, y: 1.5 };
    const a = enemy(1, 1.5, 1.5), b = enemy(2, 1.5, 1.5);
    a.speed = 1;
    s.enemies = [a, b];
    const before = { ...b.position };
    game.update(FIXED_STEP);
    expect(a.moving).toBe(true);
    expect(b.position).not.toEqual(before);
    expect(b.moving).toBe(false);
    s.players[0].alive = false;
    s.players[0].lives = 1;
    s.players[0].respawnIn = 1;
    game.update(FIXED_STEP);
    expect(a.moving).toBe(false);
  });

  it('敌人追踪受墙阻挡时不标记移动', () => {
    const game = new Game({ map: openMap });
    game.state.phase = 'combat';
    game.state.players[0].position = { x: 0.5, y: 1.5 };
    const blocked = enemy(1, 0.2, 1.5);
    blocked.speed = 1;
    // 玩家与敌人在同一格，追踪方向朝地图外的边界。
    game.state.players[0].position.x = 0.1;
    game.state.enemies = [blocked];
    game.update(FIXED_STEP);
    expect(blocked.moving).toBe(false);
  });

  it('只有实际造成伤害的敌人产生带来源的事件，受无敌时间限制', () => {
    const game = new Game({ map: openMap });
    const s = game.state;
    s.phase = 'combat';
    const p = s.players[0];
    p.position = { x: 3.5, y: 1.5 };
    s.enemies = [enemy(41, 3.5, 1.5), enemy(42, 3.5, 1.5)];
    game.update(FIXED_STEP);
    expect(p.health).toBe(92);
    expect(game.drainEvents()).toEqual([{ type: 'damage', playerId: p.id, enemyId: 41, amount: 8 }]);
    game.update(FIXED_STEP);
    expect(game.drainEvents()).toEqual([]);
    s.enemies = [s.enemies[1]];
    p.invulnerable = 0;
    game.update(FIXED_STEP);
    expect(game.drainEvents()).toEqual([{ type: 'damage', playerId: p.id, enemyId: 42, amount: 8 }]);
  });
});

describe('波次', () => {
  it('准备三秒后开始第一波，按双人人数生成敌人', () => {
    const game = new Game({ players: 2, map: openMap });
    game.update(3 - FIXED_STEP);
    expect(game.state.phase).toBe('preparing');
    expect(game.drainEvents()).toEqual([]);
    game.update(FIXED_STEP);
    expect(game.state.phase).toBe('combat');
    expect(game.state.remainingToSpawn + game.state.enemies.length).toBe(17);
    expect(game.drainEvents()).toContainEqual({ type: 'wave', wave: 1 });
  });

  it('未生成的敌人或存活敌人存在时不能清波，清波后等待两秒并恢复生命', () => {
    const game = new Game({ map: openMap });
    const s = game.state;
    s.phase = 'combat';
    s.remainingToSpawn = 1;
    game.update(FIXED_STEP);
    expect(s.phase).toBe('combat');
    s.remainingToSpawn = 0;
    s.enemies = [enemy(1, 0.5, 0.5)];
    game.update(FIXED_STEP);
    expect(s.phase).toBe('combat');
    s.enemies = [];
    s.players[0].health = 70;
    game.update(FIXED_STEP);
    expect(s.phase).toBe('cleared');
    game.update(2 - FIXED_STEP);
    expect(s.wave).toBe(1);
    game.update(FIXED_STEP);
    expect(s.wave).toBe(2);
    expect(s.phase).toBe('combat');
    expect(s.players[0].health).toBe(90);
    expect(game.drainEvents()).toContainEqual({ type: 'wave', wave: 2 });
  });
});

describe('倍率与计分', () => {
  it('击杀先提高倍率再计分，并刷新衰减计时', () => {
    const game = new Game({ map: openMap });
    const p = game.state.players[0];
    p.weapon = 'pistol';
    p.position = { x: 3.5, y: 1.5 };
    game.state.enemies = [enemy(1, 3.9, 1.5)];
    game.update(FIXED_STEP, [{ fire: true }]);
    expect(game.state.kills).toBe(1);
    expect(game.state.multiplier).toBe(2);
    expect(game.state.score).toBe(20);
    expect(game.state.multiplierTime).toBeCloseTo(2.975);
    expect(game.drainEvents().map(e => e.type)).toEqual(['shot', 'hit', 'blood']);
  });

  it('子弹撞墙时发出弹着点事件', () => {
    const game = new Game({ map: ['W....', '.....'] });
    const p = game.state.players[0];
    p.weapon = 'pistol';
    p.position = { x: 1.5, y: 0.5 };
    p.facing = { x: -1, y: 0 };
    p.fireCooldown = 0;
    const events: { type: string }[] = [];
    for (let i = 0; i < 6 && !events.some(event => event.type === 'impact'); i++) {
      game.update(FIXED_STEP, [{ fire: i === 0 }]);
      events.push(...game.drainEvents());
    }
    expect(events).toContainEqual(expect.objectContaining({ type: 'impact', weapon: 'pistol' }));
  });

  it('清波期间逐级衰减，暂停冻结计时，倍率不会低于一', () => {
    const game = new Game({ map: openMap });
    const s = game.state;
    s.phase = 'cleared'; s.phaseTime = 100;
    s.multiplier = 3; s.highestMultiplier = 3; s.multiplierTime = FIXED_STEP;
    game.setPaused(true);
    game.update(10);
    expect(s.multiplierTime).toBe(FIXED_STEP);
    expect(s.elapsed).toBe(0);
    game.setPaused(false);
    game.update(FIXED_STEP);
    expect(s.multiplier).toBe(2);
    expect(s.multiplierTime).toBeCloseTo(2.975);
    game.update(3);
    expect(s.multiplier).toBe(1);
    expect(s.multiplierTime).toBe(0);
    expect(s.highestMultiplier).toBe(3);
  });
});

describe('双人输入', () => {
  it('按玩家顺序独立移动并射击，共享倍率和分数', () => {
    const game = new Game({ players: 2, map: openMap });
    const [p1, p2] = game.state.players;
    p1.weapon = p2.weapon = 'pistol';
    p1.position = { x: 2.5, y: 1.5 };
    p2.position = { x: 4.5, y: 1.5 };
    game.state.enemies = [enemy(1, 0.5, 1.5), enemy(2, 6.5, 1.5)];
    const controls = [
      { moveY: -1, fire: true, aimX: -1, aimY: 0 },
      { moveY: 1, fire: true, aimX: 1, aimY: 0 },
    ];
    game.update(FIXED_STEP, controls);
    game.update(0.4, controls);
    expect(p1.position.y).toBeLessThan(1.5);
    expect(p2.position.y).toBeGreaterThan(1.5);
    expect([p1.kills, p2.kills]).toEqual([1, 1]);
    expect(game.state.kills).toBe(2);
    expect(game.state.multiplier).toBe(3);
    expect(game.state.score).toBe(50);
    expect(game.drainEvents().filter(e => e.type === 'hit')).toEqual(expect.arrayContaining([
      expect.objectContaining({ playerId: 1, enemyId: 1 }),
      expect.objectContaining({ playerId: 2, enemyId: 2 }),
    ]));
  });

  it('缺少第二个输入时第二名玩家不移动或开火', () => {
    const game = new Game({ players: 2, map: openMap });
    const p2 = game.state.players[1];
    const before = { ...p2.position };
    game.state.enemies = [enemy(1, 0.5, 0.5)];
    game.update(FIXED_STEP, [{ moveX: 1 }]);
    expect(p2.position).toEqual(before);
    expect(p2.kills).toBe(0);
  });
});

describe('墙体遮挡', () => {
  const map = ['.....', '..W..', '.....'];
  it('视线穿过墙体或擦过墙角时被阻挡，开放路径可见', () => {
    const game = new Game({ map });
    expect(game.hasLineOfSight({ x: 0.5, y: 1.5 }, { x: 4.5, y: 1.5 })).toBe(false);
    expect(game.hasLineOfSight({ x: 1, y: 0 }, { x: 3, y: 2 })).toBe(false);
    expect(game.hasLineOfSight({ x: 0.5, y: 0.5 }, { x: 4.5, y: 0.5 })).toBe(true);
  });

  it('子弹会被墙挡住，不会命中墙后的敌人', () => {
    const game = new Game({ map });
    const p = game.state.players[0];
    p.weapon = 'pistol';
    p.position = { x: 1.2, y: 1.5 };
    game.state.enemies = [enemy(1, 3.5, 1.5)];
    game.update(FIXED_STEP, [{ fire: true }]);
    expect(game.state.bullets).toHaveLength(1);
    game.update(0.3, [{ fire: true, aimX: 1, aimY: 0 }]);
    expect(game.state.bullets).toHaveLength(0);
    expect(game.state.enemies.map(e => e.id)).toEqual([1]);
    expect(game.drainEvents().some(e => e.type === 'hit')).toBe(false);
  });

  it('子弹沿瞄准方向飞行并延迟命中，不会自动转向其他僵尸', () => {
    const game = new Game({ map: openMap });
    const p = game.state.players[0];
    p.weapon = 'pistol';
    p.position = { x: 3.5, y: 1.5 };
    game.state.phase = 'combat';
    game.state.enemies = [enemy(1, 6.5, 1.5), enemy(2, 3.5, 0.5)];
    game.update(FIXED_STEP, [{ fire: true, aimX: 1, aimY: 0 }]);
    expect(game.state.kills).toBe(0);
    expect(game.state.bullets).toHaveLength(1);
    expect(p.facing).toEqual({ x: 1, y: 0 });
    game.update(0.25, []);
    expect(game.state.kills).toBe(0);
    game.update(0.2, []);
    expect(game.state.kills).toBe(1);
    expect(game.state.enemies.map(e => e.id)).toEqual([2]);
  });

  it.each([
    { start: { x: 1.5, y: 1.5 }, input: { moveX: 1 }, axis: 'x' as const, boundary: 1.78 },
    { start: { x: 3.5, y: 1.5 }, input: { moveX: -1 }, axis: 'x' as const, boundary: 3.22 },
    { start: { x: 2.5, y: 0.5 }, input: { moveY: 1 }, axis: 'y' as const, boundary: 0.78 },
    { start: { x: 2.5, y: 2.5 }, input: { moveY: -1 }, axis: 'y' as const, boundary: 2.22 },
  ])('从墙的各侧接近时停在墙格外：$start', ({ start, input, axis, boundary }) => {
    const game = new Game({ map });
    const p = game.state.players[0];
    p.position = { ...start };
    game.update(1, [input]);
    // 固定步长可能使角色停在距接触位置不到一个移动步长处。
    expect(Math.abs(p.position[axis] - boundary)).toBeLessThan(2.5 * FIXED_STEP + 1e-8);
    expect(axis === 'x' ? p.position.y : p.position.x).toBe(axis === 'x' ? start.y : start.x);
    expect(start[axis] < boundary ? p.position[axis] <= boundary + 1e-8 : p.position[axis] >= boundary - 1e-8).toBe(true);
  });

  it.each([0.75, 2.25])('角色可从墙外 y=%s 的通道通过', y => {
    const game = new Game({ map });
    const p = game.state.players[0];
    p.position = { x: 1.5, y };
    game.update(1, [{ moveX: 1 }]);
    expect(p.position.x).toBeCloseTo(4, 8);
    expect(p.position.y).toBe(y);
  });

  it('墙格整个深度阻挡视线，墙外紧邻路径保持可见', () => {
    const game = new Game({ map });
    for (const y of [1.01, 1.5, 1.99]) {
      expect(game.hasLineOfSight({ x: 1.5, y }, { x: 3.5, y })).toBe(false);
      expect(game.hasLineOfSight({ x: 3.5, y }, { x: 1.5, y })).toBe(false);
    }
    for (const y of [0.99, 2.01]) {
      expect(game.hasLineOfSight({ x: 1.5, y }, { x: 3.5, y })).toBe(true);
    }
  });

  it('移动不能穿墙或越出地图', () => {
    const game = new Game({ map });
    const p = game.state.players[0];
    p.position = { x: 1.5, y: 1.5 };
    game.update(1, [{ moveX: 1 }]);
    expect(p.position.x).toBeLessThanOrEqual(1.78 + 1e-8);
    game.update(3, [{ moveX: -1 }]);
    expect(p.position.x).toBeGreaterThanOrEqual(0.22 - 1e-8);
  });
});

describe('油桶爆炸', () => {
  it('子弹击中油桶后爆炸，清除油桶并炸死范围内的僵尸', () => {
    const game = new Game({ map: ['.....', '.B...', '.....'] });
    const p = game.state.players[0];
    p.weapon = 'pistol';
    p.position = { x: 0.5, y: 1.5 };
    game.state.phase = 'combat';
    game.state.remainingToSpawn = 0;
    game.state.enemies = [enemy(1, 1.5, 0.5), enemy(2, 4.5, 2.5)];
    game.update(FIXED_STEP, [{ fire: true, aimX: 1, aimY: 0 }]);
    game.update(0.3);
    expect(game.state.map[1][1]).toBe('.');
    expect(game.state.kills).toBe(1);
    expect(game.state.enemies.map(e => e.id)).toEqual([2]);
    expect(p.health).toBe(100 - BARREL_PLAYER_DAMAGE);
    const events = game.drainEvents();
    expect(events).toContainEqual({ type: 'explosion', position: { x: 1.5, y: 1.5 }, radius: BARREL_BLAST_RADIUS });
    expect(events).toContainEqual(expect.objectContaining({ type: 'blast', playerId: 1, enemyId: 1 }));
    expect(events).toContainEqual({ type: 'damage', playerId: 1, enemyId: -1, amount: BARREL_PLAYER_DAMAGE });
    expect(game.state.bullets).toHaveLength(0);
    // The cleared cell opens up movement through where the drum stood.
    p.position = { x: 0.5, y: 1.5 };
    p.health = 100;
    game.update(1, [{ moveX: 1 }]);
    expect(p.position.x).toBeGreaterThan(1.5);
  });

  it('爆炸会连锁引爆范围内的其他油桶', () => {
    const game = new Game({ map: ['......', '.B.B..', '......'] });
    const p = game.state.players[0];
    p.weapon = 'pistol';
    p.position = { x: 0.5, y: 1.5 };
    game.state.phase = 'combat';
    game.state.remainingToSpawn = 0;
    game.update(FIXED_STEP, [{ fire: true, aimX: 1, aimY: 0 }]);
    game.update(0.2);
    expect(game.state.map[1]).toBe('......');
    const explosions = game.drainEvents().filter(e => e.type === 'explosion');
    expect(explosions).toEqual([
      { type: 'explosion', position: { x: 1.5, y: 1.5 }, radius: BARREL_BLAST_RADIUS },
      { type: 'explosion', position: { x: 3.5, y: 1.5 }, radius: BARREL_BLAST_RADIUS },
    ]);
  });

  it('爆炸范围外的僵尸不受影响，墙后的油桶不会被连锁引爆', () => {
    const game = new Game({ map: ['......', '.BWB..', '......'] });
    const p = game.state.players[0];
    p.weapon = 'pistol';
    p.position = { x: 0.5, y: 1.5 };
    game.state.phase = 'combat';
    game.state.remainingToSpawn = 0;
    game.state.enemies = [enemy(1, 4.5, 1.5)];
    game.update(FIXED_STEP, [{ fire: true, aimX: 1, aimY: 0 }]);
    game.update(0.2);
    expect(game.state.map[1]).toBe('..WB..');
    expect(game.state.enemies.map(e => e.id)).toEqual([1]);
    expect(game.state.kills).toBe(0);
  });
});

describe('沙地关卡：油桶与急救包', () => {
  it('油桶格阻挡移动和寻路，但不遮挡视线', () => {
    const game = new Game({ map: ['.....', '..B..', '.....'] });
    const p = game.state.players[0];
    p.position = { x: 1.5, y: 1.5 };
    game.update(1, [{ moveX: 1 }]);
    expect(p.position.x).toBeLessThanOrEqual(1.78 + 1e-8);
    expect(game.hasLineOfSight({ x: 1.5, y: 1.5 }, { x: 3.5, y: 1.5 })).toBe(true);
  });

  it('急救包接触时回复生命并消耗，满血时保留', () => {
    const game = new Game({ map: ['.....', '.....', '.....'], medkits: [{ x: 3.5, y: 1.5 }] });
    const p = game.state.players[0];
    p.weapon = 'pistol';
    p.health = 40;
    p.position = { x: 3.5, y: 1.5 };
    game.update(FIXED_STEP);
    expect(p.health).toBe(40 + MEDKIT_HEAL);
    expect(game.state.medkits).toHaveLength(0);
    expect(game.drainEvents()).toEqual([
      { type: 'heal', playerId: 1, amount: MEDKIT_HEAL, position: { x: 3.5, y: 1.5 } },
    ]);

    const healthy = new Game({ map: ['.....', '.....', '.....'], medkits: [{ x: 3.5, y: 1.5 }] });
    const full = healthy.state.players[0];
    full.weapon = 'pistol';
    full.position = { x: 3.5, y: 1.5 };
    healthy.update(FIXED_STEP);
    expect(full.health).toBe(100);
    expect(healthy.state.medkits).toHaveLength(1);
    expect(healthy.drainEvents()).toEqual([]);
  });

  it('新一波开始时急救包重新出现', () => {
    const game = new Game({ map: ['.....', '.....', '.....'], medkits: [{ x: 3.5, y: 1.5 }] });
    game.state.phase = 'cleared';
    game.state.phaseTime = FIXED_STEP;
    game.state.medkits = [];
    game.update(FIXED_STEP);
    expect(game.state.wave).toBe(2);
    expect(game.state.medkits).toEqual([{ position: { x: 3.5, y: 1.5 } }]);
  });
});

describe('关卡选择数据', () => {
  it('所有预设关卡均可创建，急救包位于空地', () => {
    for (const level of LEVELS) {
      const game = new Game({ map: level.map, medkits: level.medkits });
      expect(game.state.players).toHaveLength(1);
      expect(level.medkits.length).toBeGreaterThan(0);
      for (const medkit of level.medkits) {
        expect(level.map[Math.floor(medkit.y)][Math.floor(medkit.x)]).toBe('.');
      }
    }
  });

  it('每关都摆放全部十种武器，且位置不与墙、油桶或急救包重叠', () => {
    for (const level of LEVELS) {
      expect(level.weapons.map(item => item.weapon)).toEqual(WEAPON_ORDER);
      for (const item of level.weapons) {
        expect(level.map[Math.floor(item.position.y)][Math.floor(item.position.x)]).toBe('.');
        expect(level.medkits.some(medkit => medkit.x === item.position.x && medkit.y === item.position.y)).toBe(false);
      }
    }
  });
});

describe('全武器拾取与切换', () => {
  const map = ['............', '............', '............'];
  const weapons = WEAPON_ORDER.map((weapon, index) => ({ weapon, position: { x: 1.5 + index, y: 1.5 } }));

  it('场景一次放下全部武器，走过拾取后可用数字键和 Q/E 切换', () => {
    const game = new Game({ map, weapons, startWeapons: ['pistol'] });
    const p = game.state.players[0];
    expect(game.state.pickups.map(item => item.weapon)).toEqual(WEAPON_ORDER);
    p.position = { x: 0.5, y: 0.5 };
    game.update(FIXED_STEP);
    expect(p.weapons).toEqual(['pistol']);
    p.position = { ...weapons[1].position };
    game.update(FIXED_STEP);
    expect(p.weapon).toBe('uzi');
    expect(p.weapons).toEqual(['pistol', 'uzi']);
    game.update(FIXED_STEP, [{ weaponSlot: 1 }]);
    expect(p.weapon).toBe('pistol');
    game.update(FIXED_STEP, [{ nextWeapon: true }]);
    expect(p.weapon).toBe('uzi');
    game.update(FIXED_STEP, [{ previousWeapon: true }]);
    expect(p.weapon).toBe('pistol');
  });

  it('霰弹枪一次打出多颗弹丸，磁轨炮贯穿同一直线上的敌人', () => {
    const shotgun = new Game({ map });
    const shooter = shotgun.state.players[0];
    shooter.position = { x: 1.5, y: 1.5 };
    shooter.weapons = ['shotgun'];
    shooter.weapon = 'shotgun';
    shotgun.update(FIXED_STEP, [{ fire: true, aimX: 1, aimY: 0 }]);
    expect(shotgun.state.bullets).toHaveLength(7);
    expect(shotgun.state.bullets.every(bullet => bullet.weapon === 'shotgun')).toBe(true);

    const rail = new Game({ map });
    const railShooter = rail.state.players[0];
    railShooter.position = { x: 1.5, y: 1.5 };
    railShooter.weapons = ['rail_gun'];
    railShooter.weapon = 'rail_gun';
    rail.state.enemies = [enemy(1, 3.5, 1.5), enemy(2, 6.5, 1.5), enemy(3, 3.5, 2.5)];
    rail.update(FIXED_STEP, [{ fire: true, aimX: 1, aimY: 0 }]);
    expect(rail.state.enemies.map(item => item.id)).toEqual([3]);
    expect(rail.drainEvents()).toContainEqual(expect.objectContaining({ type: 'rail', playerId: 1 }));
  });

  it('手雷延时爆炸，火箭命中即爆，放置类武器可布置并触发', () => {
    const grenade = new Game({ map });
    const thrower = grenade.state.players[0];
    thrower.position = { x: 2.5, y: 1.5 };
    thrower.weapons = ['grenade'];
    thrower.weapon = 'grenade';
    grenade.state.enemies = [enemy(1, 4.5, 1.5)];
    grenade.update(FIXED_STEP, [{ fire: true, aimX: 1, aimY: 0 }]);
    expect(grenade.state.bullets[0].fuse).toBeGreaterThan(0);
    grenade.update(0.8);
    expect(grenade.state.kills).toBe(1);
    expect(grenade.drainEvents()).toContainEqual(expect.objectContaining({ type: 'explosion' }));

    const rocket = new Game({ map });
    const gunner = rocket.state.players[0];
    gunner.position = { x: 1.5, y: 1.5 };
    gunner.weapons = ['rocket_launcher'];
    gunner.weapon = 'rocket_launcher';
    rocket.state.enemies = [enemy(1, 4.5, 1.5)];
    rocket.update(FIXED_STEP, [{ fire: true, aimX: 1, aimY: 0 }]);
    rocket.update(0.4);
    expect(rocket.state.kills).toBe(1);

    const placed = new Game({ map });
    const placer = placed.state.players[0];
    placer.position = { x: 2.5, y: 1.5 };
    placer.weapons = ['charge_pack'];
    placer.weapon = 'charge_pack';
    placed.update(FIXED_STEP, [{ fire: true }]);
    expect(placed.state.explosives).toHaveLength(1);
    placed.update(0.45, [{ fire: true }]);
    expect(placed.state.explosives).toHaveLength(0);
    expect(placed.drainEvents()).toContainEqual(expect.objectContaining({ type: 'explosion' }));

    const mine = new Game({ map });
    const miner = mine.state.players[0];
    miner.position = { x: 2.5, y: 1.5 };
    miner.weapons = ['claymore'];
    miner.weapon = 'claymore';
    mine.state.enemies = [enemy(1, 3.5, 1.5)];
    mine.update(FIXED_STEP, [{ fire: true, aimX: 1, aimY: 0 }]);
    expect(mine.state.explosives).toHaveLength(1);
    mine.update(0.7);
    expect(mine.state.explosives).toHaveLength(0);
    expect(mine.state.kills).toBe(1);
  });
});

describe('全部僵尸种类', () => {
  it('第一波依次出现普通、快速、强壮僵尸和红色恶魔', () => {
    const game = new Game({ map: ['............', '............', '............'] });
    const s = game.state;
    s.phase = 'combat';
    s.remainingToSpawn = 10;
    game.update(4.2);
    expect(new Set(s.enemies.map(item => item.kind))).toEqual(new Set(['zombie', 'fast_zombie', 'strong_zombie', 'red_demon']));
    expect(s.enemies.find(item => item.kind === 'strong_zombie')?.health).toBe(3);
    expect(s.enemies.find(item => item.kind === 'red_demon')?.health).toBe(6);
  });
});
