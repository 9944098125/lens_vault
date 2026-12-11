import { type IdInput, toObjectId } from '../../common/utils/object-id.js';
import { type IUser, type UserDocument, UserModel } from './user.model.js';

export interface CreateUserInput {
  name: string;
  email: string;
  passwordHash: string;
  avatar?: string | null;
  isEmailVerified?: boolean;
  isActive?: boolean;
}

export class UserRepository {
  async create(input: CreateUserInput): Promise<UserDocument> {
    return UserModel.create({
      name: input.name,
      email: input.email.trim().toLowerCase(),
      passwordHash: input.passwordHash,
      avatar: input.avatar ?? null,
      isEmailVerified: input.isEmailVerified ?? false,
      isActive: input.isActive ?? true,
    });
  }

  async findById(userId: IdInput): Promise<UserDocument | null> {
    return UserModel.findById(toObjectId(userId, 'userId')).exec();
  }

  async findByEmail(email: string): Promise<UserDocument | null> {
    return UserModel.findOne({ email: email.trim().toLowerCase() }).exec();
  }

  async findByEmailWithPasswordHash(email: string): Promise<(IUser & { _id: unknown }) | null> {
    return UserModel.findOne({ email: email.trim().toLowerCase() })
      .select('+passwordHash')
      .lean()
      .exec();
  }

  async updateLastLoginAt(userId: IdInput, loginAt = new Date()): Promise<UserDocument | null> {
    return UserModel.findByIdAndUpdate(
      toObjectId(userId, 'userId'),
      { $set: { lastLoginAt: loginAt } },
      { returnDocument: 'after' },
    ).exec();
  }
}

export const userRepository = new UserRepository();
