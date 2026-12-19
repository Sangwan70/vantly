import {
  Controller,
  HttpException,
  Post,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { RazorpayService } from '@gitroom/nestjs-libraries/services/razorpay.service';
import { ApiTags } from '@nestjs/swagger';

/**
 * RazorPay webhook receiver - the INR-billing counterpart to
 * stripe.controller.ts. Configure this URL (/razorpay) as a webhook
 * endpoint in the RazorPay Dashboard (Settings -> Webhooks) subscribed to
 * at least: subscription.activated, subscription.charged,
 * subscription.cancelled, subscription.completed, subscription.halted.
 *
 * Only reachable/meaningful when PAYMENT_GATEWAY=razorpay, but registering
 * the controller unconditionally is harmless - RazorpayService.isAvailable()
 * / verifyWebhookSignature() already fail closed when RazorPay env vars
 * aren't configured.
 */
@ApiTags('Razorpay')
@Controller('/razorpay')
export class RazorpayController {
  constructor(private readonly _razorpayService: RazorpayService) {}

  @Post('/')
  async razorpay(@Req() req: RawBodyRequest<Request>) {
    // Same path as Postiz's generic PaymentService.webhook()
    const payload = this._razorpayService.validateWebhook(
      req.rawBody as Buffer,
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      req.headers
    );
    try {
      return await this._razorpayService.processWebhook(payload);
    } catch (e) {
      throw new HttpException(e, 500);
    }
  }
}
