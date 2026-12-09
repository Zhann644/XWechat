import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GatewaySocket, XwechatClient } from '../client/gateway';
import type { Credential, Outcome, WatchEvent } from '../client/protocol';
import { startStack, waitFor } from './helpers';

function must<T>(result: Outcome<T>, label: string): T {
  if (!result.ok) assert.fail(`${label}: ${result.error}`);
  return result.value;
}

async function newClient(port: number): Promise<XwechatClient> {
  const socket = await GatewaySocket.connect(`ws://127.0.0.1:${port}/ws`);
  if (typeof socket === 'string') assert.fail(socket);
  return new XwechatClient(socket);
}

test(
  'web client flow：账号、群、角色、邀请、消息、申请与删除',
  { timeout: 120000 },
  async (t) => {
    const stack = await startStack();
    t.after(async () => {
      await stack.stop();
    });

    const alice = await newClient(stack.gatewayPort);
    const aliceSession = must(
      await alice.register('alice-password'),
      'register alice',
    );
    assert.notEqual(aliceSession.uid, '');

    must(await alice.setProfileField('nickname', 'Alice'), 'set nickname');
    const uxid = `alice-${aliceSession.uid.slice(0, 10)}`;
    must(await alice.setProfileField('uxid', uxid), 'set uxid');
    const profile = must(await alice.readProfile(), 'read profile');
    assert.equal(profile.uid, aliceSession.uid);
    assert.equal(profile.nickname, 'Alice');
    assert.equal(profile.uxid, uxid);

    const continued = must(await alice.continueSession(), 'continue alice');
    assert.equal(continued.uid, aliceSession.uid);

    const aliceLogin = await newClient(stack.gatewayPort);
    const loginSession = must(
      await aliceLogin.login(uxid, 'alice-password'),
      'login by uxid',
    );
    assert.equal(loginSession.uid, aliceSession.uid);
    aliceLogin.close();

    const gid = must(await alice.createGroup(), 'create group');
    assert.notEqual(gid, '');
    must(await alice.setGroupName(gid, 'Web 测试群'), 'set group name');
    must(await alice.setSetting(gid, 'visibility', 'public'), 'visibility');
    const discovered = must(await alice.discoverGroups(), 'discover');
    assert.ok(discovered.includes(gid));

    must(await alice.setRoleRank(gid, 'helper', 5), 'create role');
    for (const permission of [
      'messages.read',
      'messages.write',
      'applications.apply',
      'members.leave',
    ])
      must(
        await alice.addRolePermission(gid, 'helper', permission),
        `add ${permission}`,
      );

    must(
      await alice.addRolePermission(gid, 'visitor', 'applications.apply'),
      'allow visitor applications',
    );

    must(await alice.setRoleRank(gid, 'helper', 6), 'update role rank');
    must(
      await alice.addRolePermission(gid, 'helper', 'invites.manage'),
      'temporary permission',
    );
    must(
      await alice.removeRolePermission(gid, 'helper', 'invites.manage'),
      'remove permission',
    );

    const helper = must(await alice.getRole(gid, 'helper'), 'get role');
    assert.equal(helper.rank, 6);
    assert.ok(helper.permissions.includes('messages.write'));
    assert.ok(helper.permissions.includes('applications.apply'));
    assert.equal(helper.permissions.includes('invites.manage'), false);

    must(await alice.setSetting(gid, 'memberRole', 'helper'), 'memberRole');

    const settings = must(await alice.readSettings(gid), 'read settings');
    assert.equal(settings.visibility, 'public');
    assert.equal(settings.memberRole, 'helper');
    assert.ok(settings.roles.some((role) => role.name === 'helper'));

    const invite = must(await alice.createInvite(gid), 'create invite');
    assert.notEqual(invite, '');
    const inviteInfo = must(
      await alice.getInvite(gid, invite),
      'invite detail',
    );
    assert.equal(inviteInfo.createdBy, aliceSession.uid);

    const bob = await newClient(stack.gatewayPort);
    const bobSession = must(await bob.register('bob-password'), 'register bob');
    assert.notEqual(bobSession.uid, '');

    must(await bob.redeemInvite(gid, invite), 'redeem invite');
    const members = must(await alice.listMembers(gid), 'list members');
    const bobMember = members.find((member) => member.uid === bobSession.uid);
    assert.ok(bobMember);
    assert.equal(bobMember.role, 'helper');

    const extraInvite = must(await alice.createInvite(gid), 'extra invite');
    must(await alice.revokeInvite(gid, extraInvite), 'revoke invite');
    const invites = must(await alice.listInvites(gid), 'list invites');
    assert.equal(invites.includes(extraInvite), false);

    const events: WatchEvent[] = [];
    const watch = must(
      await alice.watch(
        `/group/${gid}/messages`,
        (event) => events.push(event),
        { recursive: false },
      ),
      'watch messages',
    );

    const mid = must(
      await bob.sendMessage(gid, 'hello from bob'),
      'send message',
    );
    await waitFor(() => events.length > 0, 'watch event');
    const watched = events[0];
    assert.ok(watched);
    assert.equal(watched.kind, 'created');
    assert.equal(watched.path, `/group/${gid}/messages/${mid}`);
    must(await watch.close(), 'close watch');

    const mids = must(await alice.listMessages(gid), 'list messages');
    assert.ok(mids.includes(mid));
    const message = must(await alice.readMessage(gid, mid), 'read message');
    assert.equal(message.body, 'hello from bob');
    assert.equal(message.sender, bobSession.uid);

    must(await bob.leaveGroup(gid), 'leave group');
    const afterLeave = must(
      await alice.listMembers(gid),
      'members after leave',
    );
    assert.equal(
      afterLeave.some((member) => member.uid === bobSession.uid),
      false,
    );

    must(await bob.applyToGroup(gid), 'apply to group');
    const applications = must(
      await alice.listApplications(gid),
      'list applications',
    );
    const application = applications.find(
      (item) => item.uid === bobSession.uid,
    );
    assert.ok(application);
    assert.equal(application.status, 'pending');

    must(
      await alice.reviewApplication(gid, bobSession.uid, 'approved'),
      'approve application',
    );
    const afterApprove = must(
      await alice.listMembers(gid),
      'members after approve',
    );
    assert.ok(afterApprove.some((member) => member.uid === bobSession.uid));

    // 转让 / 解散走另一个群，避免影响上面的成员断言。
    const extraGid = must(await alice.createGroup(), 'create transfer group');
    const transferInvite = must(
      await alice.createInvite(extraGid),
      'create transfer invite',
    );
    must(
      await bob.redeemInvite(extraGid, transferInvite),
      'join transfer group',
    );
    must(await alice.transferOwner(extraGid, bobSession.uid), 'transfer owner');
    const bobGroups = must(await bob.listMyGroups(), 'bob groups');
    assert.ok(bobGroups.includes(extraGid));
    must(await bob.dissolveGroup(extraGid), 'dissolve group');
    const aliceGroupsAfterDissolve = must(
      await alice.listMyGroups(),
      'alice groups after dissolve',
    );
    assert.equal(aliceGroupsAfterDissolve.includes(extraGid), false);

    const bobCredential = bob.currentCredential;
    assert.ok(bobCredential);
    must(await bob.deleteAccount(), 'delete account');
    assert.equal(bob.currentCredential, undefined);

    const stale = await newClient(stack.gatewayPort);
    stale.setCredential(bobCredential as Credential);
    const staleContinue = await stale.continueSession();
    assert.equal(staleContinue.ok, false);

    const aliceCredential = alice.currentCredential;
    assert.ok(aliceCredential);
    must(await alice.logout(), 'logout');
    const staleAlice = await newClient(stack.gatewayPort);
    staleAlice.setCredential(aliceCredential as Credential);
    const staleAliceContinue = await staleAlice.continueSession();
    assert.equal(staleAliceContinue.ok, false);

    alice.close();
    bob.close();
    stale.close();
    staleAlice.close();
  },
);
