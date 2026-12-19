import { CreateOrgUserDto } from '@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto';
import { HttpException, Injectable } from '@nestjs/common';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { AddTeamMemberDto } from '@gitroom/nestjs-libraries/dtos/settings/add.team.member.dto';
import { AdminAddTeamMemberDto } from '@gitroom/nestjs-libraries/dtos/settings/admin.add.team.member.dto';
import { PricingPlansService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing-plans.service';
import { PaymentGatewaySettingsService } from '@gitroom/nestjs-libraries/database/prisma/settings/payment-gateway-settings.service';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import dayjs from 'dayjs';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { Organization, ShortLinkPreference, User } from '@prisma/client';
import { AutopostService } from '@gitroom/nestjs-libraries/database/prisma/autopost/autopost.service';

@Injectable()
export class OrganizationService {
  constructor(
    private _organizationRepository: OrganizationRepository,
    private _notificationsService: NotificationService,
    private _pricingPlansService: PricingPlansService,
    private _paymentGatewaySettingsService: PaymentGatewaySettingsService
  ) {}
  async createOrgAndUser(
    body: Omit<CreateOrgUserDto, 'providerToken'> & { providerId?: string },
    ip: string,
    userAgent: string
  ) {
    return this._organizationRepository.createOrgAndUser(
      body,
      this._notificationsService.hasEmailProvider(),
      ip,
      userAgent,
      OrganizationService.isSuperAdminEmail(body.email)
    );
  }

  // A user registering with the email configured in SUPER_ADMIN_USER is
  // automatically granted super admin access on account creation.
  private static isSuperAdminEmail(email: string) {
    const superAdminEmail = process.env.SUPER_ADMIN_USER;
    return (
      !!superAdminEmail &&
      !!email &&
      email.toLowerCase() === superAdminEmail.trim().toLowerCase()
    );
  }

  async getCount() {
    return this._organizationRepository.getCount();
  }

  async createMaxUser(id: string, name: string, saasName: string, email: string) {
    return this._organizationRepository.createMaxUser(id, name, saasName, email);
  }

  async addUserToOrg(
    userId: string,
    id: string,
    orgId: string,
    role: 'USER' | 'ADMIN'
  ) {
    const billingEnforced =
      await this._paymentGatewaySettingsService.isBillingEnforced();
    return this._organizationRepository.addUserToOrg(
      userId,
      id,
      orgId,
      role,
      billingEnforced
    );
  }

  getOrgById(id: string) {
    return this._organizationRepository.getOrgById(id);
  }

  getOrgByIdWithSubscription(id: string) {
    return this._organizationRepository.getOrgByIdWithSubscription(id);
  }

  getAccountOverview(orgId: string) {
    return this._organizationRepository.getAccountOverview(orgId);
  }

  getOrgByApiKey(api: string) {
    return this._organizationRepository.getOrgByApiKey(api);
  }

  async canUseSuperAdminApi(orgId: string) {
    const [superAdmin, privilegedOther] = await Promise.all([
      this._organizationRepository.getSuperAdminUser(orgId),
      this._organizationRepository.getPrivilegedNonSuperAdminUser(orgId),
    ]);

    return !!superAdmin && !privilegedOther;
  }

  getUserOrg(id: string) {
    return this._organizationRepository.getUserOrg(id);
  }

  getOrgsByUserId(userId: string) {
    return this._organizationRepository.getOrgsByUserId(userId);
  }

  updateApiKey(orgId: string) {
    return this._organizationRepository.updateApiKey(orgId);
  }

  // ---- additional API keys ----
  static readonly MAX_EXTRA_API_KEYS = 20;

  listApiKeys(orgId: string) {
    return this._organizationRepository.listApiKeys(orgId);
  }

  async createApiKey(orgId: string, name: string) {
    const clean = (name || '').trim().slice(0, 60);
    if (!clean) {
      throw new Error('Give the key a name.');
    }
    if ((await this._organizationRepository.countApiKeys(orgId)) >= OrganizationService.MAX_EXTRA_API_KEYS) {
      throw new Error(`You can have up to ${OrganizationService.MAX_EXTRA_API_KEYS} additional keys.`);
    }
    return this._organizationRepository.createApiKey(orgId, clean);
  }

  rotateApiKeyById(orgId: string, id: string) {
    return this._organizationRepository.rotateApiKeyById(orgId, id);
  }

  renameApiKey(orgId: string, id: string, name: string) {
    return this._organizationRepository.renameApiKey(orgId, id, (name || '').trim().slice(0, 60));
  }

  deleteApiKey(orgId: string, id: string) {
    return this._organizationRepository.deleteApiKey(orgId, id);
  }

  getTeam(orgId: string) {
    return this._organizationRepository.getTeam(orgId);
  }

  async setStreak(organizationId: string, type: 'start' | 'end') {
    return this._organizationRepository.setStreak(organizationId, type);
  }

  getOrgByCustomerId(customerId: string) {
    return this._organizationRepository.getOrgByCustomerId(customerId);
  }

  getOrgByRazorpaySubscriptionId(razorpaySubscriptionId: string) {
    return this._organizationRepository.getOrgByRazorpaySubscriptionId(
      razorpaySubscriptionId
    );
  }

  updateRazorpaySubscription(
    organizationId: string,
    razorpaySubscriptionId: string,
    razorpaySubscriptionStatus?: string
  ) {
    return this._organizationRepository.updateRazorpaySubscription(
      organizationId,
      razorpaySubscriptionId,
      razorpaySubscriptionStatus
    );
  }

  async inviteTeamMember(org: Organization, user: User, body: AddTeamMemberDto) {
    const timeLimit = dayjs().add(2, 'day').format('YYYY-MM-DD HH:mm:ss');
    const id = makeId(5);
    const url =
      process.env.FRONTEND_URL +
      `/?org=${AuthService.signJWT({ ...body, orgId: org.id, timeLimit, id })}`;
    if (body.sendEmail) {
      const inviter = user.name
        ? `${user.name} (${user.email})`
        : user.email;
      await this._notificationsService.sendEmail(
        body.email,
        `${user.name || user.email} invited you to join "${org.name}"`,
        `${inviter} has invited you to join the "${org.name}" team.<br /><a href="${url}">Accept the invitation</a> to get started.<br />The link will expire in 2 days.`
      );
    }
    return { url };
  }

  async addTeamMemberByEmail(org: Organization, body: AdminAddTeamMemberDto) {
    // See PaymentGatewaySettingsService.isBillingEnforced's doc comment -
    // replaces the old `!process.env.STRIPE_PUBLISHABLE_KEY` billing-off
    // proxy that misfired on a RazorPay-configured deployment.
    const billingEnforced =
      await this._paymentGatewaySettingsService.isBillingEnforced();
    const tier =
      // @ts-ignore
      org?.subscription?.subscriptionTier ||
      (!billingEnforced ? 'ULTIMATE' : 'FREE');

    const pricing = await this._pricingPlansService.getPricingMap();
    if (!pricing[tier].team_members) {
      throw new HttpException(
        'The organization plan does not include team members',
        400
      );
    }

    const users = await this._organizationRepository.getUsersByEmail(
      body.email
    );
    if (!users.length) {
      throw new HttpException('No Postiz account found for this email', 400);
    }

    if (users.length > 1) {
      throw new HttpException(
        'Multiple accounts exist for this email (different login providers)',
        400
      );
    }

    const [user] = users;

    const userOrgs = await this._organizationRepository.getOrgsByUserId(
      user.id
    );
    if (userOrgs.some((current) => current.id === org.id)) {
      throw new HttpException(
        'User is already a member of this organization',
        400
      );
    }

    const added = await this._organizationRepository.addUserToOrg(
      user.id,
      makeId(5),
      org.id,
      body.role as 'USER' | 'ADMIN',
      billingEnforced
    );

    if (!added) {
      throw new HttpException(
        'Could not add the user to the organization',
        400
      );
    }

    return { added: true };
  }

  async deleteTeamMember(org: Organization, userId: string) {
    const userOrgs = await this._organizationRepository.getOrgsByUserId(userId);
    const findOrgToDelete = userOrgs.find((orgUser) => orgUser.id === org.id);
    if (!findOrgToDelete) {
      throw new Error('User is not part of this organization');
    }

    // @ts-ignore
    const myRole = org.users[0].role;
    const userRole = findOrgToDelete.users[0].role;
    const myLevel = myRole === 'USER' ? 0 : myRole === 'ADMIN' ? 1 : 2;
    const userLevel = userRole === 'USER' ? 0 : userRole === 'ADMIN' ? 1 : 2;

    if (myLevel < userLevel) {
      throw new Error('You do not have permission to delete this user');
    }

    return this._organizationRepository.deleteTeamMember(org.id, userId);
  }

  disableOrEnableNonSuperAdminUsers(orgId: string, disable: boolean) {
    return this._organizationRepository.disableOrEnableNonSuperAdminUsers(
      orgId,
      disable
    );
  }

  getShortlinkPreference(orgId: string) {
    return this._organizationRepository.getShortlinkPreference(orgId);
  }

  updateShortlinkPreference(orgId: string, shortlink: ShortLinkPreference) {
    return this._organizationRepository.updateShortlinkPreference(
      orgId,
      shortlink
    );
  }
}
