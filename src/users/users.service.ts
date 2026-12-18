import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../common/audit-log.service';
import { CreateUserDto } from './dto/create-user.dto';
import { t } from '../i18n/i18n';

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private auditLog: AuditLogService,
    private jwt: JwtService,
  ) {}

  // Token "login sebagai" — role di token = role TARGET, jadi aksesnya
  // persis seperti peserta itu sendiri (PermissionsGuard baca role dari
  // token). Sengaja dibatasi: cuma ke role Peserta (bukan admin/staf
  // lain), nggak bisa berantai, umur 1 jam, dan tercatat di audit log.
  async impersonate(targetUserId: string, actorUserId: string, actorImpersonatorId?: string) {
    if (actorImpersonatorId) {
      throw new ForbiddenException(t('errors.users.impersonateNested'));
    }
    if (targetUserId === actorUserId) throw new BadRequestException(t('errors.users.impersonateSelf'));
    const user = await this.prisma.users.findUnique({ where: { user_id: targetUserId } });
    if (!user) throw new NotFoundException(t('errors.users.notFound'));
    if (user.role !== 'Peserta') {
      throw new ForbiddenException(t('errors.users.impersonateParticipantOnly'));
    }

    await this.auditLog.log(actorUserId, 'impersonate_user', 'users', user.user_id, user.username);
    const accessToken = await this.jwt.signAsync(
      { sub: user.user_id, username: user.username, role: user.role, imp: actorUserId },
      { expiresIn: '1h' },
    );
    return {
      accessToken,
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

  async findAll() {
    const users = await this.prisma.users.findMany({
      orderBy: { created_at: 'desc' },
      select: {
        user_id: true,
        username: true,
        first_name: true,
        last_name: true,
        email: true,
        role: true,
        affiliation: true,
        created_at: true,
      },
    });
    return users.map((u) => ({
      userId: u.user_id,
      username: u.username,
      firstName: u.first_name,
      lastName: u.last_name,
      email: u.email,
      role: u.role,
      affiliation: u.affiliation,
      createdAt: u.created_at,
    }));
  }

  async create(dto: CreateUserDto, actorUserId?: string) {
    // Trim sama seperti registrasi (lihat AuthService.register).
    const username = dto.username.trim();
    const email = dto.email.trim();
    if (!username) throw new BadRequestException(t('errors.users.usernameRequired'));

    const existingUsername = await this.prisma.users.findUnique({ where: { username } });
    if (existingUsername) throw new ConflictException(t('errors.users.usernameTaken'));

    const existingEmail = await this.prisma.users.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });
    if (existingEmail) throw new ConflictException(t('errors.users.emailTaken'));

    const roleExists = await this.prisma.roles.findUnique({ where: { name: dto.role } });
    if (!roleExists) throw new NotFoundException(t('errors.users.roleNotFound', { role: dto.role }));

    const hashedPassword = await bcrypt.hash(dto.password, 10);
    const user = await this.prisma.users.create({
      data: {
        username,
        password: hashedPassword,
        hash_algorithm: 'bcrypt',
        first_name: dto.firstName,
        last_name: dto.lastName,
        gender: dto.gender,
        affiliation: dto.affiliation,
        email,
        phone: dto.phone,
        country: dto.country,
        role: dto.role,
      },
    });
    await this.auditLog.log(actorUserId, 'create_user', 'users', user.user_id, dto.username);
    return { userId: user.user_id, username: user.username, role: user.role };
  }

  async findOne(userId: string) {
    const user = await this.prisma.users.findUnique({
      where: { user_id: userId },
      select: {
        user_id: true,
        username: true,
        first_name: true,
        last_name: true,
        email: true,
        phone: true,
        affiliation: true,
        country: true,
        gender: true,
        role: true,
        created_at: true,
        photo_url: true,
      },
    });
    if (!user) throw new NotFoundException(t('errors.users.notFound'));

    const conferenceName = { conference_papers_conference_idToconference: { select: { conference_name: true } } };
    const [papers, participant, payments, coAuthored] = await Promise.all([
      this.prisma.papers.findMany({
        where: { submitter_id: userId },
        select: { paper_id: true, paper_title: true, paper_status: true, conference_status: true, ...conferenceName },
      }),
      this.prisma.participant.findUnique({
        where: { attendance_id: userId },
        select: {
          is_member: true,
          payment_status: true,
          total_amount: true,
          conference: { select: { conference_name: true } },
        },
      }),
      this.prisma.payments.findMany({
        where: { submitter_id: userId },
        select: { payment_id: true, total_amount: true, payment_status: true, papers: { select: { paper_title: true } } },
      }),
      // Paper orang lain yang mencantumkan user ini sebagai penulis —
      // paper_writers nggak punya FK ke users, jadi dicocokkan lewat email.
      this.prisma.paper_writers.findMany({
        where: {
          email: { equals: user.email, mode: 'insensitive' },
          papers: { submitter_id: { not: userId } },
        },
        select: {
          role: true,
          papers: { select: { paper_id: true, paper_title: true, conference_status: true, ...conferenceName } },
        },
      }),
    ]);

    return {
      userId: user.user_id,
      username: user.username,
      firstName: user.first_name,
      lastName: user.last_name,
      email: user.email,
      phone: user.phone,
      affiliation: user.affiliation,
      country: user.country,
      gender: user.gender,
      role: user.role,
      createdAt: user.created_at,
      photoUrl: user.photo_url,
      papers: papers.map((p) => ({
        paperId: p.paper_id,
        title: p.paper_title,
        paperStatus: p.paper_status,
        conferenceStatus: p.conference_status,
        conferenceName: p.conference_papers_conference_idToconference?.conference_name ?? null,
      })),
      coAuthoredPapers: coAuthored.map((w) => ({
        paperId: w.papers.paper_id,
        title: w.papers.paper_title,
        conferenceStatus: w.papers.conference_status,
        conferenceName: w.papers.conference_papers_conference_idToconference?.conference_name ?? null,
        writerRole: w.role,
      })),
      participant: participant
        ? {
            conferenceName: participant.conference?.conference_name ?? null,
            isMember: participant.is_member,
            paymentStatus: participant.payment_status,
            totalAmount: participant.total_amount != null ? Number(participant.total_amount) : null,
          }
        : null,
      payments: payments.map((p) => ({
        paymentId: p.payment_id,
        paperTitle: p.papers?.paper_title ?? null,
        amount: p.total_amount != null ? Number(p.total_amount) : null,
        status: p.payment_status,
      })),
    };
  }

  async remove(userId: string, actorUserId: string) {
    if (userId === actorUserId) {
      throw new BadRequestException(t('errors.users.deleteSelf'));
    }
    const user = await this.prisma.users.findUnique({ where: { user_id: userId } });
    if (!user) throw new NotFoundException(t('errors.users.notFound'));

    // Hapus user ini mengikutsertakan (cascade) paper, payment, participant,
    // dan penugasan reviewer terkait — semua relasi ke users di schema.prisma
    // memang onDelete: Cascade. FE WAJIB konfirmasi eksplisit soal ini
    // sebelum manggil endpoint ini.
    await this.prisma.users.delete({ where: { user_id: userId } });
    await this.auditLog.log(actorUserId, 'delete_user', 'users', userId, user.username);
    return { deleted: true };
  }

  async updateRole(userId: string, role: string, actorUserId?: string) {
    const user = await this.prisma.users.findUnique({ where: { user_id: userId } });
    if (!user) throw new NotFoundException(t('errors.users.notFound'));

    const roleExists = await this.prisma.roles.findUnique({ where: { name: role } });
    if (!roleExists) throw new NotFoundException(t('errors.users.roleNotFound', { role }));

    const updated = await this.prisma.users.update({
      where: { user_id: userId },
      data: { role },
    });
    await this.auditLog.log(actorUserId, 'update_user_role', 'users', userId, role);
    return { userId: updated.user_id, role: updated.role };
  }
}
