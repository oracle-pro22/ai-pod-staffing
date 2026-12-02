/* Offline real-roster role foundation tests. No Oracle/OCI or account writes. */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const root = path.resolve(__dirname, '..');
const originalLoad = Module._load;
let appContext;
let liveSnapshot;
Module._load = function (id, parent, main) {
  if (id === 'server-only') return {};
  if (id === '@/context/StaffingAppProvider') return { useStaffingApp: () => appContext };
  if (id === '@/lib/use-live-workspace') return { useLiveWorkspace: () => ({ snapshot: liveSnapshot, error: '', refresh() {} }) };
  if (id === 'next/navigation') return { useRouter: () => ({ refresh() {} }) };
  if (id.startsWith('@/')) id = path.join(root, id.slice(2));
  return originalLoad.call(this, id, parent, main);
};
require.extensions['.tsx'] = require.extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }, fileName: filename,
}).outputText, filename);

const { highestStaffingRole, ROLE_CODES } = require('../types/roles.ts');
const { canPerform, rolePermission, configuredRolePermission } = require('../lib/role-policy.ts');
const { canCaptainAct } = require('../lib/live-permissions.ts');
const { selectIdentityPerson, selectVisiblePeople } = require('../lib/selectors.ts');
const { manualPeopleForSlot, ManualPodEditor } = require('../components/screens/fitment/ManualPodEditor.tsx');
const { FinalPodDetails } = require('../components/screens/requests/FinalPodDetails.tsx');
const { LiveAssignments } = require('../components/screens/requests/LiveAssignments.tsx');
const { AvailabilityScreen } = require('../components/screens/availability/AvailabilityScreen.tsx');
const { RoleSelector } = require('../components/shell/RoleSelector.tsx');
const { OnboardingEntry, deliverableOptionLabel } = require('../components/entry/OnboardingEntry.tsx');
const { onboardingDateIssue, onboardingEntryIssue, onboardingHours } = require('../lib/onboarding-validation.ts');
const { AccountAccess } = require('../components/screens/administration/AccountAccess.tsx');

test('first-login skills entry shows skill guidance without invented skills or a percentage field', () => {
  const html = render(OnboardingEntry, { initial: { status: 'DRAFT', revision: 1, full_name: 'Real Employee', daily_hours: 8, weekly_hours: 40,
    skills: [{ interest_id: 'S1', interest_name: 'Communication' }], deliverables: [
      { deliverable_id: 'D1', deliverable_name: 'Content Communication Review', project_name: 'New Service Launch' },
      { deliverable_id: 'D2', deliverable_name: 'Content Communication Review', project_name: 'Enablement' },
    ] }, sessionKey: 'safe-page-fingerprint' });
  assert.match(html, /FIRST-LOGIN SETUP|FIRST.LOGIN SETUP/);
  assert.doesNotMatch(html, /We calculate allocation from dated hours/);
  assert.match(html, /Search skills by name/); assert.match(html, /Search deliverables by name/);
  assert.match(html, /small preference signal/); assert.match(html, /does not change your proficiency/);
  assert.doesNotMatch(html, /<select[^>]*>.*Content Communication Review/s);
  assert.doesNotMatch(html, /name="allocation|name="activePods|Remove skill/);
  assert.match(html, /staffing-persona-session/); assert.doesNotMatch(html, /aps1\./);
});

test('first-login deliverable labels include project context and never render undefined', () => {
  assert.equal(deliverableOptionLabel({ deliverable_name: 'Content Communication Review', project_name: 'Ignored fallback',
    display_name: 'Content Communication Review — New Service Launch' }), 'Content Communication Review — New Service Launch');
  assert.equal(deliverableOptionLabel({ deliverable_name: 'Content Communication Review', project_name: 'Enablement' }),
    'Content Communication Review — Enablement');
  assert.equal(deliverableOptionLabel({ deliverable_name: 'Content Communication Review' }), 'Content Communication Review');
  assert.doesNotMatch(deliverableOptionLabel({ deliverable_name: 'Content Communication Review' }), /undefined/);
});

test('first-login source contains no Captain review hold', () => {
  const source = fs.readFileSync(path.join(root, 'components/entry/OnboardingEntry.tsx'), 'utf8');
  assert.doesNotMatch(source, /Captain review required|needs review|Check review status|hold your profile for review/);
  assert.match(source, /Current work counts toward your capacity when you save your profile/);
});

test('first-login setup uses shared styled dropdowns and explains deliverable interest', () => {
  const source = fs.readFileSync(path.join(root, 'components/entry/OnboardingEntry.tsx'), 'utf8');
  assert.doesNotMatch(source, /<select|<option/);
  assert.match(source, /DropdownField/);
  for (const label of ['Proficiency', 'Experience level', 'Contribution', 'Type']) {
    assert.match(source, new RegExp(`label=["']${label}["']`));
  }
  assert.match(source, /Consider me for future work with this deliverable/);
  assert.match(source, /preference only\. Your experience level is recorded separately/);
});

test('first-login setup distinguishes the confirmation period from individual plans', () => {
  const source = fs.readFileSync(path.join(root, 'components/entry/OnboardingEntry.tsx'), 'utf8');
  assert.match(source, /Availability confirmation period/);
  assert.match(source, /Your current work and planned leave/);
  assert.match(source, /Keep every work and leave entry within these dates/);
  assert.match(source, /Period starts/);
  assert.match(source, /Period ends/);
});

test('first-login current-work wording keeps the existing external-work contract', () => {
  const source = fs.readFileSync(path.join(root, 'components/entry/OnboardingEntry.tsx'), 'utf8');
  assert.match(source, /value: 'EXTERNAL', label: 'Current work'/);
  assert.match(source, /Current work:<\/strong> Add commitments/);
  assert.match(source, /Leave:<\/strong> Add any planned time off/);
  assert.doesNotMatch(source, /value: 'POD'|Existing POD work|Your existing POD role/);
  assert.match(source, /Work or leave name \{requiredMark\}/);
  assert.match(source, /Total hours across these dates \{requiredMark\}/);
  assert.match(source, /required type="number" min="0.01" step="0.01" value=\{onboardingHours\(w\)\}/);
  assert.match(source, /We suggest 8 hours per weekday/);
  assert.match(source, /WORK_TYPE_OPTIONS.find\(option => option.value === w.kind\)\?\.label/);
  assert.match(source, /I’m ready to save my profile\./);
  assert.match(source, /total_hours: Number\(onboardingHours\(w\)\)/);
});

test('onboarding date errors identify the entry, both ranges, and the correction', () => {
  const work = [{ starts_on: '2026-10-19', ends_on: '2026-10-23' }, { starts_on: '2026-11-09', ends_on: '2026-11-13' }];
  const issue = onboardingDateIssue('2026-10-15', '2026-10-30', work);
  assert.equal(issue.entryIndex, 1);
  for (const value of ['Entry 2', '2026-11-09 to 2026-11-13', '2026-10-15 to 2026-10-30', 'Change this entry', 'extend the confirmation period']) {
    assert.ok(issue.message.includes(value), issue.message);
  }
  assert.equal(onboardingDateIssue('2026-10-15', '2026-12-30', work), null);
  assert.equal(onboardingDateIssue('2026-10-15', '2026-12-30', [{ starts_on: '2026-10-15', ends_on: '2026-12-30' }]), null);
  assert.match(onboardingDateIssue('2026-10-15', '2026-12-30', [{ starts_on: '2026-10-14', ends_on: '2026-10-15' }]).message, /outside your confirmed period/);
});

test('onboarding rejects missing, impossible and reversed dates before API submission', () => {
  for (const value of ['', '2026-02-30', '2026-13-01', 'not-a-date']) {
    assert.match(onboardingDateIssue(value, '2026-12-30', []).message, /Enter valid Period/);
    assert.match(onboardingDateIssue('2026-10-15', '2026-12-30', [{ starts_on: value, ends_on: '2026-11-13' }]).message, /Entry 1: enter valid/);
  }
  assert.match(onboardingDateIssue('2026-11-13', '2026-11-09', []).message, /Period ends.*on or after Period starts/);
  assert.match(onboardingDateIssue('2026-10-15', '2026-12-30', [{ starts_on: '2026-11-13', ends_on: '2026-11-09' }]).message, /Entry 1: End.*before Start/);
});

test('onboarding date limits match server complete-week boundaries and work-entry limit', () => {
  assert.equal(onboardingDateIssue('2026-10-12', '2027-01-10', []), null);
  assert.match(onboardingDateIssue('2026-10-12', '2027-01-11', []).message, /13 complete weeks/);
  assert.equal(onboardingDateIssue('2026-10-12', '2027-01-10', [{ starts_on: '2026-10-12', ends_on: '2027-01-03' }]), null);
  assert.match(onboardingDateIssue('2026-10-12', '2027-01-10', [{ starts_on: '2026-10-12', ends_on: '2027-01-04' }]).message, /Split this work or leave/);
});

test('weekday suggestions recalculate until overridden and use inclusive UTC dates', () => {
  const entry = { starts_on: '2026-12-07', ends_on: '2027-02-11', hoursOverride: null };
  assert.equal(onboardingHours(entry), '392');
  for (const [start, end, hours] of [
    ['2026-12-07', '2026-12-11', '40'], ['2026-12-11', '2026-12-14', '16'],
    ['2026-12-12', '2026-12-13', '0'], ['2026-12-14', '2026-12-14', '8'],
    ['2026-12-14', '2026-12-11', ''], ['', '2026-12-11', ''],
  ]) assert.equal(onboardingHours({ ...entry, starts_on: start, ends_on: end }), hours);
  for (const hoursOverride of ['5', '0', ''])
    assert.equal(onboardingHours({ ...entry, ends_on: '2026-12-10', hoursOverride }), hoursOverride);
});

test('work and leave require positive hours per entry; no entries are required', () => {
  assert.equal(onboardingEntryIssue([]), null);
  for (const kind of ['EXTERNAL', 'LEAVE']) {
    const good = { kind, title: 'Sales review', starts_on: '2026-12-07', ends_on: '2026-12-11', hoursOverride: null };
    assert.equal(onboardingEntryIssue([good]), null);
    assert.equal(onboardingEntryIssue([{ ...good, hoursOverride: '5.25' }]), null);
    for (const hoursOverride of ['', '0', '-1', 'NaN', '0.001']) {
      const issue = onboardingEntryIssue([good, { ...good, hoursOverride }]);
      assert.equal(issue.field, 'hours'); assert.equal(issue.entryIndex, 1); assert.match(issue.message, /Sales review/);
    }
    assert.match(onboardingEntryIssue([{ ...good, starts_on: '2026-12-12', ends_on: '2026-12-13' }]).message, /weekday/);
  }
});

test('onboarding validates on Continue, direct Review and final save, and focuses invalid fields', () => {
  const source = fs.readFileSync(path.join(root, 'components/entry/OnboardingEntry.tsx'), 'utf8');
  assert.match(source, /if \(dateIssue\).*setError\(dateIssue.message\); setStep\(1\); return false;/);
  assert.match(source, /goTo\(step \+ 1\)/);
  assert.match(source, /goTo\(i\)/);
  assert.match(source, /next === 2 && !validateWork\(\)/);
  assert.match(source, /if \(!validateWork\(\)\) return;/);
  assert.match(source, /work-\$\{issue.entryIndex\}-\$\{issue.field\}.*focus\(/);
  assert.match(source, /role="alert" tabIndex=\{-1\} ref=\{errorRef\}/);
  assert.match(source, /aria-describedby=.*setup-error/);
});

test('account management states history retention and exposes no password controls', () => {
  const html = render(AccountAccess);
  assert.match(html, /Existing assignments and history are retained/);
  assert.match(html, /Search accounts/); assert.doesNotMatch(html, /type="password"|password_hash|token_hash/);
});

function permission(resourceCode, accessScope = 'full', actions = []) {
  return { resourceCode, accessScope, canView: true, canCreate: false, canUpdate: false, canApprove: false, canExport: false, canAdminister: false,
    ...Object.fromEntries(actions.map(action => [action, true])) };
}
function definition(name, permissions) { return { code: ROLE_CODES[name], name, active: true, permissions }; }
function fixture(grants = ['SYSTEM_ADMINISTRATOR', 'POD_CAPTAIN', 'POD_LEAD']) {
  const roles = [
    definition('Administrator', [permission('TEAM_SKILLS'), permission('MY_AVAILABILITY'), permission('AI_FITMENT')]),
    definition('POD Captain', [permission('REQUESTS', 'full', ['canCreate']), permission('AI_FITMENT', 'full', ['canApprove'])]),
    definition('POD Lead', [permission('MY_SKILLS', 'own', ['canCreate', 'canUpdate']), permission('MY_AVAILABILITY', 'own', ['canCreate']), permission('REQUESTS', 'scoped', ['canUpdate'])]),
    definition('POD Member', [permission('TEAM_SKILLS', 'own')]),
  ];
  const person = (id, name) => ({ id, name, initials: name[0], jobTitle: '', location: '', allocationPct: 0, activePods: 0, skills: [], availability: [] });
  return { identity: { personId: 'SELF', role: highestStaffingRole(grants), sessionMode: 'password' },
    people: [person('OTHER', 'Other employee'), person('SELF', 'Signed-in employee')], requests: [],
    authorization: { grantedRoleCodes: grants, roles: roles.filter(role => grants.includes(role.code)), roleCatalogue: roles, userRoles: [] },
    demoIdentity: { podLeadPersonId: 'WRONG', podMemberPersonId: 'WRONG' } };
}
function context(data = fixture()) {
  appContext = { data, state: { role: data.identity.role }, dispatch() {}, notify() {}, setRole() {} };
  return data;
}
function render(Component, props = {}) { return renderToStaticMarkup(React.createElement(Component, props)); }

test('highest role is deterministic and does not manufacture lower-role grants', () => {
  for (const grants of [['POD_MEMBER', 'POD_LEAD', 'POD_CAPTAIN', 'SYSTEM_ADMINISTRATOR'], ['SYSTEM_ADMINISTRATOR', 'POD_LEAD']]) {
    assert.equal(highestStaffingRole(grants), 'Administrator');
  }
  assert.equal(highestStaffingRole(['POD_LEAD', 'POD_CAPTAIN']), 'POD Captain');
  assert.equal(highestStaffingRole(['POD_MEMBER', 'POD_LEAD']), 'POD Lead');
  assert.equal(highestStaffingRole(['POD_MEMBER']), 'POD Member');
  assert.equal(highestStaffingRole(['UNKNOWN']), undefined);
});

test('signed capabilities retain Captain and self-service actions under the Administrator interface', () => {
  const { authorization } = fixture();
  assert.equal(canPerform('Administrator', 'AI_FITMENT', 'canApprove', authorization), true);
  assert.equal(canPerform('Administrator', 'REQUESTS', 'canCreate', authorization), true);
  assert.equal(canPerform('Administrator', 'MY_SKILLS', 'canUpdate', authorization), true);
  assert.equal(canPerform('Administrator', 'MY_AVAILABILITY', 'canCreate', authorization), true);
  assert.equal(rolePermission('Administrator', 'MY_AVAILABILITY', authorization).accessScope, 'full');
  assert.equal(configuredRolePermission('Administrator', 'AI_FITMENT', authorization).canApprove, false);
});

test('the Administrator configuration catalogue cannot grant Captain actions to an Administrator-only account', () => {
  const { authorization } = fixture(['SYSTEM_ADMINISTRATOR']);
  assert.equal(configuredRolePermission('POD Captain', 'AI_FITMENT', authorization).canApprove, true);
  assert.equal(canPerform('Administrator', 'AI_FITMENT', 'canApprove', authorization), false);
  assert.equal(canPerform('Administrator', 'MY_SKILLS', 'canUpdate', authorization), false);
  authorization.roles = authorization.roleCatalogue; // Even an accidentally broad catalogue is not the signed grant list.
  assert.equal(canPerform('Administrator', 'REQUESTS', 'canCreate', authorization), false);
  authorization.grantedRoleCodes = [];
  assert.equal(canPerform('Administrator', 'TEAM_SKILLS', 'canView', authorization), false);
});

test('shared Captain approval permits another owner and self-approval but requires a current Captain permission', () => {
  const identity = { person_id: 'SELF', roles: ['SYSTEM_ADMINISTRATOR', 'POD_CAPTAIN'], permissions: [
    { role: 'POD_CAPTAIN', resource: 'AI_FITMENT', scope: 'FULL', actions: ['view', 'approve'] },
  ] };
  assert.equal(canCaptainAct(identity, 'AI_FITMENT', 'approve', 'OTHER'), true);
  assert.equal(canCaptainAct(identity, 'AI_FITMENT', 'approve', 'SELF'), true);
  assert.equal(canCaptainAct({ ...identity, roles: ['SYSTEM_ADMINISTRATOR'] }, 'AI_FITMENT', 'approve', 'SELF'), false);
  assert.equal(canCaptainAct({ ...identity, permissions: [] }, 'AI_FITMENT', 'approve', 'SELF'), false);
  identity.permissions[0].scope = 'LOCKED';
  assert.equal(canCaptainAct(identity, 'AI_FITMENT', 'approve', 'OTHER'), false);
  identity.permissions[0].scope = 'OWN';
  assert.equal(canCaptainAct(identity, 'AI_FITMENT', 'approve', 'OTHER'), false);
  assert.equal(canCaptainAct(identity, 'AI_FITMENT', 'approve', 'SELF'), true);
});

test('manual selection uses explicit role grants, deduplicates people and excludes other selected slots', () => {
  const people = [
    { person_id: 'AMY', full_name: 'Amy', role_codes: ['POD_CAPTAIN', 'POD_LEAD'] },
    { person_id: 'BOTH', full_name: 'Both', role_codes: ['POD_LEAD', 'POD_MEMBER'] },
    { person_id: 'BOTH', full_name: 'Both', role_codes: ['POD_LEAD', 'POD_MEMBER'] },
    { person_id: 'MEMBER', full_name: 'Member', role_codes: ['POD_MEMBER'] },
  ];
  const slots = [{ person_id: 'BOTH', role: 'POD_LEAD', manual: false }, { person_id: '', role: 'POD_MEMBER', manual: true }];
  assert.deepEqual(manualPeopleForSlot(people, slots, 0).map(p => p.person_id), ['AMY', 'BOTH']);
  assert.deepEqual(manualPeopleForSlot(people, slots, 1).map(p => p.person_id), ['MEMBER']);
  slots[1].person_id = 'AMY';
  const html = render(ManualPodEditor, { people, slots, selected: [], leadCount: 1, memberCount: 1, busy: false, onClose() {}, onPreview() {} });
  assert.match(html, /Choose people with an active grant/);
  assert.match(html, /disabled="">Calculate preview/);
});

test('Administrator self availability uses the signed-in person, never the first directory row', () => {
  const data = context();
  assert.equal(selectIdentityPerson(data, 'Administrator').id, 'SELF');
  assert.equal(selectVisiblePeople(data, 'Administrator').length, 2);
  const html = render(AvailabilityScreen);
  assert.match(html, /My availability/);
  assert.match(html, /Signed-in employee/);
  assert.match(html, /Add availability event/);
  assert.doesNotMatch(html, /Other employee — capacity/);
});

test('own availability maintenance follows update grants, not the Administrator display role', () => {
  const data = context();
  const owner = data.people.find(p => p.id === 'SELF');
  owner.availability = [{ id: 1, title: 'Future leave', eventType: 'Leave', startsOn: '2099-01-05',
    endsOn: '2099-01-06', allocatedHours: 8, status: 'ACTIVE', revision: 1 }];
  assert.doesNotMatch(render(AvailabilityScreen), />Edit<|End \/ cancel/);
  const permission = data.authorization.roles.find(r => r.code === 'POD_LEAD').permissions
    .find(p => p.resourceCode === 'MY_AVAILABILITY');
  permission.canUpdate = true;
  assert.match(render(AvailabilityScreen), />Edit</);
  assert.match(render(AvailabilityScreen), /End \/ cancel/);
  owner.availability[0].status = 'CANCELLED';
  assert.doesNotMatch(render(AvailabilityScreen), />Edit<|End \/ cancel/);
  owner.availability[0].status = 'ACTIVE';
  owner.availability[0].endsOn = '2000-01-06';
  owner.availability[0].startsOn = '2000-01-05';
  assert.doesNotMatch(render(AvailabilityScreen), />Edit<|End \/ cancel/);
  owner.availability[0].endsOn = '2099-01-06';
  assert.match(render(AvailabilityScreen), /Adjust remaining/);
  permission.canUpdate = false;
  assert.doesNotMatch(render(AvailabilityScreen), /Adjust remaining|End \/ cancel/);
});

test('authenticated roles are a single badge, not a persona selector', () => {
  context();
  const html = render(RoleSelector);
  assert.match(html, /Current profile: Administrator/);
  assert.doesNotMatch(html, /<select|<option/);
});

test('closure controls use server-assigned Lead capability regardless of the highest display role', () => {
  for (const grant of ['POD_LEAD', 'POD_CAPTAIN', 'SYSTEM_ADMINISTRATOR']) {
    context(fixture([grant]));
    liveSnapshot = { requests: [{ request_id: 'REQ', title: 'Request', status: 'STAFFED', can_close: true }], assignments: [], summary: {}, people: [] };
    for (const [Component, props] of [[FinalPodDetails, { requestId: 'REQ' }], [LiveAssignments, {}]]) {
      assert.match(render(Component, props), /Close project/);
      liveSnapshot.requests[0].can_close = false;
      assert.doesNotMatch(render(Component, props), /Close project/);
      delete liveSnapshot.requests[0].can_close;
      assert.doesNotMatch(render(Component, props), /Close project/);
      liveSnapshot.requests[0].can_close = true;
    }
  }
});
