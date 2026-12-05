import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createCharacterController } from '../src/character-animation.js';

const REQUIRED_PARTS = [
  'head', 'torso', 'left_upper_arm', 'right_upper_arm', 'left_forearm', 'right_forearm',
  'left_hand', 'right_hand', 'left_leg', 'right_leg', 'left_boot', 'right_boot',
];

function createPlayer() {
  const root = new THREE.Group();
  for (const name of REQUIRED_PARTS) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1));
    mesh.name = name;
    root.add(mesh);
  }
  return createCharacterController(root, 'player');
}

function createZombie() {
  const root = new THREE.Group();
  for (const name of ['head', 'torso', 'left_arm', 'right_arm', 'left_hand', 'right_hand', 'left_leg', 'right_leg', 'left_boot', 'right_boot']) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1));
    mesh.name = name;
    root.add(mesh);
  }
  return createCharacterController(root, 'zombie');
}

describe('枪械射击姿势', () => {
  it('持续开火时手臂保持前伸，只在射击时轻微后坐', () => {
    const controller = createPlayer();
    const samples: number[] = [];
    for (let frame = 0; frame <= 55; frame++) {
      // Three shots per second, matching the pistol's normal fire cadence.
      if (frame % 20 === 0 && frame < 60) controller.triggerShoot();
      controller.update(1 / 60);
      if ([10, 19, 25, 30, 39, 50].includes(frame)) samples.push(controller.pivots.rightArm.rotation.x);
    }
    expect(samples.every(value => value < -1.2)).toBe(true);
    // Recoil moves the arm back slightly but never back to the idle pose.
    expect(Math.max(...samples)).toBeGreaterThan(-1.45);
  });

  it('松开攻击后手臂回到待机姿势', () => {
    const controller = createPlayer();
    controller.triggerShoot();
    for (let frame = 0; frame < 60; frame++) controller.update(1 / 60);
    expect(controller.pivots.rightArm.rotation.x).toBeGreaterThan(-0.1);
  });
});

describe('僵尸合并手臂模型', () => {
  it('left_arm/right_arm 模型也能绑定关节并播放行走动作', () => {
    const controller = createZombie();
    controller.setAction('walk');
    controller.update(0.1);
    const first = controller.pivots.leftLeg.rotation.x;
    controller.update(0.2);
    const second = controller.pivots.leftLeg.rotation.x;
    expect(first).not.toBe(second);
    expect(Math.abs(second)).toBeGreaterThan(0.01);
    expect(controller.pivots.leftArm.rotation.x).toBeLessThan(-1);
  });
});
