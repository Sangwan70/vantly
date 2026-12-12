'use client';

import React, { FC, useCallback, useMemo } from 'react';
import useSWR from 'swr';
import { FormProvider, useForm } from 'react-hook-form';
import { classValidatorResolver } from '@hookform/resolvers/class-validator';
import { SetPasswordDto } from '@gitroom/nestjs-libraries/dtos/users/set-password.dto';
import { Input } from '@gitroom/react/form/input';
import { Button } from '@gitroom/react/form/button';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { ChangePasswordComponent } from '@gitroom/frontend/components/settings/change-password.component';

const usePasswordStatus = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch('/user/password-status')).json();
  }, []);
  return useSWR<{ hasPassword: boolean; provider: string }>(
    'user-password-status',
    load
  );
};

// Change Password when the account has a password; otherwise (an account that
// signed up with Google, GitHub, ...) Set Password, so it can also sign in with
// its email and password.
export const PasswordSettingsComponent = () => {
  const { data, mutate } = usePasswordStatus();

  if (!data) {
    return null;
  }

  return data.hasPassword ? (
    <ChangePasswordComponent />
  ) : (
    <SetPasswordComponent onDone={() => mutate()} />
  );
};

export const SetPasswordComponent: FC<{ onDone: () => void }> = ({
  onDone,
}) => {
  const t = useT();
  const fetch = useFetch();
  const toast = useToaster();
  const resolver = useMemo(() => classValidatorResolver(SetPasswordDto), []);
  const form = useForm({ resolver });

  const submit = useCallback(async (val: any) => {
    const response = await fetch('/user/set-password', {
      method: 'POST',
      body: JSON.stringify(val),
    });

    if (!response.ok) {
      const { message } = await response
        .json()
        .catch(() => ({ message: undefined }));
      toast.show(
        message || t('password_set_failed', 'Could not set the password'),
        'warning'
      );
      return;
    }

    form.reset({ password: '', repeatPassword: '' });
    toast.show(t('password_set', 'Password set'), 'success');
    onDone();
  }, []);

  return (
    <div className="flex flex-col gap-[16px] mt-[16px] bg-sixth border-fifth border rounded-[4px] p-[24px]">
      <h3 className="text-[20px]">{t('set_password', 'Set Password')}</h3>
      <div className="text-[14px] opacity-80">
        {t(
          'set_password_description',
          'You sign in with a social account. Add a password to also sign in with your email and password.'
        )}
      </div>
      <FormProvider {...form}>
        {/* Not a <form>: this box sits inside the profile settings form, and a
            form inside a form is submitted by the browser itself (a GET that
            puts the fields in the address) instead of by this handler. */}
        <div className="flex flex-col gap-[16px]">
          <Input
            label={t('new_password', 'New Password')}
            name="password"
            type="password"
            placeholder=""
            autoComplete="new-password"
          />
          <Input
            label={t('repeat_new_password', 'Repeat New Password')}
            name="repeatPassword"
            type="password"
            placeholder=""
            autoComplete="new-password"
          />
          <div>
            <Button type="button" onClick={form.handleSubmit(submit)}>{t('set_password', 'Set Password')}</Button>
          </div>
        </div>
      </FormProvider>
    </div>
  );
};
