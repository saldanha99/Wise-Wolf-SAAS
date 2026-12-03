import { supabase } from '../../lib/supabase';

export async function downloadTeacherOnboardingGuide(mediaPath: string, version: number) {
    const result = await supabase.storage.from('teacher-onboarding-private').download(mediaPath);
    if (result.error || !result.data) throw new Error('Não foi possível baixar o guia. Tente novamente.');

    const url = URL.createObjectURL(result.data);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `guia-teacher-v${version}.pdf`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
