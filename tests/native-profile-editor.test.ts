import assert from 'node:assert/strict';
import { test } from 'node:test';
import { componentHarness, elements, type TestElement } from './component-harness.ts';
import { fixture } from './server-fixture.ts';
import type { Profile } from '../lib/server/contracts.ts';

test('native editor saves changes to an existing profile and preserves a radius edited elsewhere', async () => {
    const f = fixture();
    try {
        const actor = await f.professional('Native professional');
        const getProfile = async () => {
            const response = await f.request('profile', 'GET', undefined, actor.cookie);
            assert.equal(response.status, 200);
            return ((await response.json()) as { profile: Profile }).profile;
        };
        const initial = await getProfile();
        assert.equal(initial.serviceRadiusKm, 30);
        const legal = await (await f.request('legal/config')).json();
        let action: Promise<void> | undefined;
        let destination = '';
        const view = componentHarness('../mobile/src/screens.tsx', {
            'react-native': { View: 'View', Switch: 'Switch', Text: 'Text' },
            './data': { useData: () => ({ data: legal }) },
            './ui': {
                s: {}, words: { en: { consent: 'Consent', save: 'Save', description: 'Bio' } },
                Button: 'Button', Field: 'Field',
                useAction: () => ({ run: (fn: () => Promise<void>) => { action = fn(); } }),
            },
            './api': {
                pending: () => false,
                mutate: async (_key: string, path: string, payload: Record<string, unknown>, method: string) => {
                    assert.equal(payload.processingConsent, true);
                    assert.equal(payload.processingVersion, f.env.LEGAL_POLICY_VERSION);
                    const result = await f.request(path.slice(1), method, payload, actor.cookie);
                    assert.equal(result.status, 200);
                    return result.json();
                },
            },
        });
        const control = (type: string, prop: string, label: string): TestElement['props'] => {
            const tree = view.call('Editor', { lang: 'en', user: actor.user, profile: true, initial,
                open: (next: string) => { destination = next; } });
            const match = elements(tree).find(node => node.type === type && node.props[prop] === label);
            assert.ok(match, label);
            return match.props;
        };
        const bio = 'Updated description from the native editor';
        (control('Field', 'label', 'Bio').onChange as (text: string) => void)(bio);
        (control('Switch', 'accessibilityLabel', 'Consent').onValueChange as (value: boolean) => void)(true);
        const elsewhere = await f.request('profile', 'PATCH', { ...initial, serviceRadiusKm: 65 }, actor.cookie);
        assert.equal(elsewhere.status, 200);
        const save = control('Button', 'title', 'Save');
        assert.equal(save.disabled, false);
        (save.onPress as () => void)();
        assert.ok(action);
        await action;
        const updated = await getProfile();
        assert.equal(updated.bio, bio);
        assert.equal(updated.serviceRadiusKm, 65);
        assert.equal(destination, 'account');
        view.unmount();
    } finally {
        f.sqlite.close();
    }
});
