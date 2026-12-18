import { BadRequestException, ConflictException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { MailerService } from '../mailer/mailer.service';
import { EmailTemplateService } from '../email-template/email-template.service';
import { RegisterDto } from './dto/register.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { requestLang, t, type Lang } from '../i18n/i18n';
import { recipientLang } from '../i18n/recipient-lang';

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 jam

// Username persis ATAU email tanpa peduli huruf besar/kecil. Data lama
// (sync ocs2) punya akun kembar yang emailnya cuma beda kapital (mis.
// "rina@" vs "Rina@") — dulu findFirst ambil sembarang satu, jadi user
// bisa "nyasar" ke akun lamanya yang nggak ada paper/tagihannya.
function loginIdentifierWhere(usernameOrEmail: string) {
  const v = usernameOrEmail.trim();
  return { OR: [{ username: v }, { email: { equals: v, mode: 'insensitive' as const } }] };
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private mailer: MailerService,
    private emailTemplate: EmailTemplateService,
  ) {}

  async findProfile(userId: string) {
    const user = await this.prisma.users.findUnique({
      where: { user_id: userId },
      select: {
        first_name: true,
        last_name: true,
        email: true,
        gender: true,
        affiliation: true,
        phone: true,
        country: true,
        locale: true,
      },
    });
    return user
      ? {
          firstName: user.first_name,
          lastName: user.last_name,
          email: user.email,
          gender: user.gender,
          affiliation: user.affiliation,
          phone: user.phone,
          country: user.country,
          locale: user.locale,
        }
      : null;
  }

  async updateLocale(userId: string, locale: Lang) {
    await this.prisma.users.update({ where: { user_id: userId }, data: { locale } });
    return { locale, saved: true };
  }

  // Urutan validasi & aturan ini niru persis UserServiceImpl.createUser di
  // CMS-IAPA-BE (Java) lama: cek password match dulu, baru cek username,
  // baru email, dan role SELALU dipaksa "Peserta" apa pun yang dikirim FE
  // (di Java lama field role di request itu ada tapi nggak pernah dipakai).
  async register(dto: RegisterDto) {
    if (dto.password !== dto.repeatPassword) {
      throw new BadRequestException(t('errors.auth.passwordMismatch'));
    }

    // Spasi di awal/akhir username & email dibuang — login nge-trim
    // input, jadi username " budi" yang kesimpen apa adanya nggak akan
    // pernah cocok (kasus nyata: 12 akun nggak bisa login pakai username).
    const username = dto.username.trim();
    const email = dto.email.trim();
    if (!username) throw new BadRequestException(t('errors.users.usernameRequired'));

    const existingUsername = await this.prisma.users.findUnique({ where: { username } });
    if (existingUsername) throw new ConflictException(t('errors.users.usernameTaken'));

    const existingEmail = await this.prisma.users.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });
    if (existingEmail) throw new ConflictException(t('errors.users.emailTaken'));

    const hashedPassword = await bcrypt.hash(dto.password, 10);

    const user = await this.prisma.users.create({
      data: {
        username,
        first_name: dto.firstName,
        last_name: dto.lastName,
        email,
        password: hashedPassword,
        hash_algorithm: 'bcrypt',
        gender: dto.gender,
        affiliation: dto.affiliation,
        phone: dto.phone,
        country: dto.country,
        role: 'Peserta',
        terms_accepted_at: new Date(),
        // Bahasa tampilan saat mendaftar (header Accept-Language dari FE).
        locale: requestLang(),
      },
    });

    return {
      userId: user.user_id,
      username: user.username,
      firstName: user.first_name,
      lastName: user.last_name,
      email: user.email,
      role: user.role,
      affiliation: user.affiliation,
      phone: user.phone,
    };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const updated = await this.prisma.users.update({
      where: { user_id: userId },
      data: {
        first_name: dto.firstName,
        last_name: dto.lastName,
        gender: dto.gender,
        affiliation: dto.affiliation,
        phone: dto.phone,
        country: dto.country,
      },
    });
    return this.findProfile(updated.user_id);
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.users.findUnique({ where: { user_id: userId } });
    if (!user) throw new BadRequestException(t('errors.users.notFound'));

    const valid = await bcrypt.compare(dto.currentPassword, user.password);
    if (!valid) throw new UnauthorizedException(t('errors.auth.currentPasswordWrong'));

    const hashedPassword = await bcrypt.hash(dto.newPassword, 10);
    await this.prisma.users.update({
      where: { user_id: userId },
      data: { password: hashedPassword, hash_algorithm: 'bcrypt' },
    });
    return { changed: true };
  }

  // SENGAJA selalu balikin pesan generik yang sama baik akunnya ketemu
  // maupun nggak — biar orang luar nggak bisa dipakai buat nebak-nebak
  // email/username mana yang terdaftar (user enumeration).
  async forgotPassword(usernameOrEmail: string) {
    const genericResult = { sent: true };
    // Kalau ada akun kembar, reset yang PALING BARU — itu yang dipakai
    // sekarang (akun lama biasanya sisa pendaftaran tahun sebelumnya).
    const user = await this.prisma.users.findFirst({
      where: loginIdentifierWhere(usernameOrEmail),
      orderBy: { created_at: { sort: 'desc', nulls: 'last' } },
    });
    if (!user) return genericResult;

    const token = randomBytes(32).toString('hex');
    await this.prisma.password_reset_tokens.create({
      data: {
        token,
        user_id: user.user_id,
        expires_at: new Date(Date.now() + RESET_TOKEN_TTL_MS),
      },
    });

    const resetLink = `${process.env.FRONTEND_URL || 'https://dev-ocs.iapa.or.id'}/reset-password?token=${token}`;
    const { subject, bodyHtml } = await this.emailTemplate.render('password_reset', {
      firstName: user.first_name,
      resetLink,
    }, recipientLang(user));
    try {
      await this.mailer.sendMail(user.email, subject, bodyHtml, undefined, { type: 'password_reset', relatedId: user.user_id });
    } catch (err: any) {
      // Jangan biarin kegagalan kirim email (mis. SMTP belum
      // dikonfigurasi) balik jadi 500 ke client — itu bakal jadi celah
      // enumeration (akun ada = error, akun nggak ada = sukses). Log di
      // server aja buat ops, tetap balikin respons generik yang sama.
      this.logger.error(`Gagal kirim email reset password ke ${user.email}: ${err.message}`);
    }
    return genericResult;
  }

  async resetPassword(token: string, newPassword: string) {
    const row = await this.prisma.password_reset_tokens.findUnique({ where: { token } });
    if (!row || row.used_at || row.expires_at < new Date()) {
      throw new BadRequestException(t('errors.auth.resetLinkInvalid'));
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await this.prisma.$transaction([
      this.prisma.users.update({
        where: { user_id: row.user_id },
        data: { password: hashedPassword, hash_algorithm: 'bcrypt' },
      }),
      this.prisma.password_reset_tokens.update({
        where: { token },
        data: { used_at: new Date() },
      }),
    ]);
    return { reset: true };
  }

  async login(usernameOrEmail: string, password: string) {
    // Bisa >1 kandidat kalau ada akun kembar (lihat loginIdentifierWhere) —
    // masuk ke akun yang password-nya cocok; kalau cocok di beberapa, yang
    // paling baru. Password diverifikasi bcrypt, sama seperti
    // BCryptPasswordEncoder di backend Java (akun migrasi tetap bisa login).
    const candidates = await this.prisma.users.findMany({
      where: loginIdentifierWhere(usernameOrEmail),
      orderBy: { created_at: { sort: 'desc', nulls: 'last' } },
    });
    let user: (typeof candidates)[number] | undefined;
    for (const c of candidates) {
      if (await bcrypt.compare(password, c.password)) {
        user = c;
        break;
      }
    }
    if (!user) throw new UnauthorizedException(t('errors.auth.invalidCredentials'));

    const payload = {
      sub: user.user_id,
      username: user.username,
      role: user.role,
    };

    return {
      accessToken: await this.jwt.signAsync(payload),
      user: {
        userId: user.user_id,
        username: user.username,
        firstName: user.first_name,
        lastName: user.last_name,
        email: user.email,
        role: user.role,
      },
    };
  }
}
