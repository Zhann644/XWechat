import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { Login } from '@/app/components/login.js';
import { App } from '@/app/app.js';
import { installRegisteredStyles } from '@/core/style.js';
import { installTheme } from '@/ui/theme.js';
import { click, query, tick } from './helpers.js';

installTheme();
installRegisteredStyles();

test('登录弹窗默认显示登录界面并切换注册界面', () => {
  const login = Login();
  const parent = document.createElement('div');
  document.body.append(parent);
  login.mount(parent);

  const element = login.element;
  assert.equal(login.mode, 'login');
  assert.ok(query(element, '[data-testid="login-title"]'));
  assert.ok(query(element, '[data-testid="register-title"]'));

  const cover = query<HTMLElement>(element, '[data-testid="auth-cover"]');
  const loginForm = query<HTMLElement>(
    element,
    '[data-testid="login-form"]',
  );
  const registerForm = query<HTMLElement>(
    element,
    '[data-testid="register-form"]',
  );
  const switchButton = query<HTMLElement>(
    element,
    '[data-testid="auth-switch"]',
  );
  const loginShape = cover.style.clipPath;
  const content = query<HTMLElement>(
    element,
    '[data-testid="auth-content"]',
  );
  assert.match(cover.style.transition, /left 700ms/);
  assert.match(cover.style.transition, /clip-path 700ms/);
  assert.match(cover.style.transition, /padding-left 700ms/);
  assert.equal(content.lastElementChild, cover);
  assert.ok(content.firstElementChild?.contains(loginForm));
  assert.ok(content.firstElementChild?.contains(registerForm));
  assert.ok(!cover.style.background.includes('rgba'));
  assert.match(loginForm.style.transition, /opacity/);
  assert.match(registerForm.style.transition, /opacity/);
  assert.equal(cover.style.width, 'calc(50% + 18px)');
  assert.equal(cover.style.left, 'calc(50% - 18px)');
  assert.match(loginShape, /shape\(/);
  assert.equal(loginForm.style.opacity, '1');
  assert.equal(registerForm.style.opacity, '0');
  assert.equal(switchButton.textContent, '去注册');

  click(switchButton);
  assert.equal(login.mode, 'register');
  assert.equal(cover.style.left, '0%');
  assert.equal(cover.style.paddingLeft, '32px');
  assert.equal(cover.style.paddingRight, '50px');
  assert.notEqual(cover.style.clipPath, loginShape);
  assert.equal(loginForm.style.opacity, '0');
  assert.equal(registerForm.style.opacity, '1');
  assert.equal(switchButton.textContent, '去登录');

  click(switchButton);
  assert.equal(login.mode, 'login');
  assert.equal(cover.style.left, 'calc(50% - 18px)');
  assert.equal(cover.style.paddingLeft, '50px');
  assert.equal(cover.style.paddingRight, '32px');
  assert.equal(cover.style.clipPath, loginShape);
  assert.equal(loginForm.style.opacity, '1');
  assert.equal(registerForm.style.opacity, '0');
  assert.equal(switchButton.textContent, '去注册');

  login.dispose();
  parent.remove();
});

test('登录提交后上移淡出并显示加载状态，结束后触发回调', async () => {
  let done = false;
  const login = Login().onDone(() => {
    done = true;
  });
  const parent = document.createElement('div');
  document.body.append(parent);
  login.mount(parent);

  const content = query<HTMLElement>(
    login.element,
    '[data-testid="auth-content"]',
  );
  const loader = query<HTMLElement>(
    login.element,
    '[data-testid="auth-loading"]',
  );
  const submit = query<HTMLElement>(
    login.element,
    '[data-testid="login-submit"]',
  );

  click(submit);
  assert.equal(content.style.opacity, '0');
  assert.match(content.style.transform, /translateY/);
  assert.equal(loader.style.opacity, '0');

  await tick(300);
  assert.equal(loader.style.opacity, '1');
  assert.ok(loader.querySelector('.xw-spinner'));
  assert.match(loader.textContent ?? '', /正在登录/);

  await tick(2100);
  assert.equal(done, true);

  login.dispose();
  parent.remove();
});

test('注册提交后显示注册加载状态', async () => {
  const login = Login();
  const parent = document.createElement('div');
  document.body.append(parent);
  login.mount(parent);

  click(query(login.element, '[data-testid="auth-switch"]'));
  click(query(login.element, '[data-testid="register-submit"]'));

  const content = query<HTMLElement>(
    login.element,
    '[data-testid="auth-content"]',
  );
  assert.equal(content.style.opacity, '0');
  assert.match(content.style.transform, /translateY/);

  await tick(300);
  const loader = query<HTMLElement>(
    login.element,
    '[data-testid="auth-loading"]',
  );
  assert.match(loader.textContent ?? '', /正在注册/);
  assert.ok(loader.querySelector('.xw-spinner'));

  login.dispose();
  parent.remove();
});

test('用户按钮打开登录弹窗', () => {
  const root = App();
  const parent = document.createElement('div');
  document.body.append(parent);
  root.mount(parent);

  click(query(root.element, '[aria-label="用户"]'));
  const panel = document.querySelector('.xw-modal.is-open');
  assert.ok(panel);
  const modalPanel = panel?.querySelector<HTMLElement>('.xw-modal-panel');
  assert.equal(modalPanel?.style.width, '680px');
  assert.equal(modalPanel?.style.height, '520px');
  const modalContent = panel?.querySelector<HTMLElement>(
    '.xw-modal-content',
  );
  assert.equal(modalContent?.style.padding, '0px');
  const closeButton = panel?.querySelector<HTMLElement>(
    '[data-testid="modal-close"]',
  );
  assert.equal(closeButton?.style.display, 'none');
  assert.ok(panel?.querySelector('[data-testid="login-title"]'));
  assert.ok(panel?.querySelector('[data-testid="auth-switch"]'));

  root.dispose();
  parent.remove();
});

test('登录加载结束后关闭登录弹窗', async () => {
  const root = App();
  const parent = document.createElement('div');
  document.body.append(parent);
  root.mount(parent);

  click(query(root.element, '[aria-label="用户"]'));
  assert.ok(document.querySelector('.xw-modal.is-open'));
  click(query(document, '[data-testid="login-submit"]'));
  await tick(2500);
  assert.ok(!document.querySelector('.xw-modal'));

  root.dispose();
  parent.remove();
});
