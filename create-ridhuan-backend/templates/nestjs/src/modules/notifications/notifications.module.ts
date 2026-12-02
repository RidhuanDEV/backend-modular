import { Module } from "@nestjs/common";
import { NotificationsController } from "./notifications.controller";
import { NotificationsService } from "./notifications.service";
// @feature:email-worker:start
import { MailModule } from "../../platform/mail/mail.module";
// @feature:email-worker:end

@Module({
  imports: [
    // @feature:email-worker:start
    MailModule,
    // @feature:email-worker:end
  ],
  controllers: [NotificationsController],
  providers: [NotificationsService],
})
export class NotificationsModule {}
