import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import configuration from './config/configuration';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { SecurityHeadersInterceptor } from './common/interceptors/security-headers.interceptor';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { DatabaseModule } from './database/database.module';
import { RedisInfrastructureModule } from './infrastructure/redis';
import { StorageModule } from './infrastructure/storage/storage.module';
import { QueueModule } from './infrastructure/queue/queue.module';
import { AuthModule } from './modules/auth/auth.module';
import { SystemModule } from './modules/system/system.module';
import { MasterDataModule } from './modules/master-data/master-data.module';
import { OrganisationModule } from './modules/organisation/organisation.module';
import { OrganisationLockGuard } from './modules/organisation/organisation-lock.guard';
import { PlaceModule } from './modules/place/place.module';
import { WorkforceModule } from './modules/workforce/workforce.module';
import { PermitModule } from './modules/permit/permit.module';
import { ApprovalModule } from './modules/approval/approval.module';
import { ExecutionModule } from './modules/execution/execution.module';
import { IsolationExecutionModule } from './modules/isolation-execution/isolation-execution.module';
import { LototoModule } from './modules/lototo/lototo.module';
import { RestorationModule } from './modules/restoration/restoration.module';
import { SimopsModule } from './modules/simops/simops.module';
import { DailyProgressModule } from './modules/daily-progress/daily-progress.module';
import { RevalidationModule } from './modules/revalidation/revalidation.module';
import { IncidentsModule } from './modules/incidents/incidents.module';
import { InvestigationModule } from './modules/investigation/investigation.module';
import { IncidentClosureModule } from './modules/incident-closure/incident-closure.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { DashboardsModule } from './modules/dashboards/dashboards.module';
import { BillingModule } from './modules/billing/billing.module';
import { ClosureModule } from './modules/closure/closure.module';
import { LoggingModule } from './modules/logging/logging.module';
import { MailModule } from './infrastructure/mail/mail.module';
import { PlatformModule } from './modules/platform/platform.module';
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      envFilePath: ['.env', '../.env', '../infrastructure/.env'],
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? 'info',
        transport:
          process.env.NODE_ENV !== 'production'
            ? { target: 'pino-pretty', options: { singleLine: true } }
            : undefined,
        autoLogging: true,
        customProps: () => ({ service: 'ptw-api' }),
      },
    }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: config.get<number>('rateLimit.ttlMs') ?? 60000,
          limit: config.get<number>('rateLimit.limit') ?? 100,
        },
      ],
    }),
    MailModule,
    DatabaseModule,
    RedisInfrastructureModule,
    StorageModule,
    QueueModule,
    LoggingModule,
    AuthModule,
    SystemModule,
    MasterDataModule,
    OrganisationModule,
    PlaceModule,
    WorkforceModule,
    ClosureModule,
    IncidentClosureModule,
    PermitModule,
    ApprovalModule,
    ExecutionModule,
    LototoModule,
    IsolationExecutionModule,
    RestorationModule,
    SimopsModule,
    DailyProgressModule,
    RevalidationModule,
    IncidentsModule,
    InvestigationModule,
    NotificationsModule,
    DashboardsModule,
    BillingModule,
    PlatformModule,
  ],
  providers: [
    JwtAuthGuard,
    RolesGuard,
    OrganisationLockGuard,
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_INTERCEPTOR, useClass: SecurityHeadersInterceptor },
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
    { provide: APP_GUARD, useExisting: RolesGuard },
    { provide: APP_GUARD, useExisting: OrganisationLockGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
