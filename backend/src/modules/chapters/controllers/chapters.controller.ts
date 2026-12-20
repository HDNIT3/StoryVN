import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { Public } from '../../../common/decorators/public.decorator.js';
import { Roles } from '../../../common/decorators/roles.decorator.js';
import { AuthGuard } from '../../../common/guards/auth.guard.js';
import { RolesGuard } from '../../../common/guards/roles.guard.js';
import { UserRole } from '../../users/schemas/user.schema.js';
import { ChaptersService } from '../services/chapters.service.js';
import { BulkSubmitChaptersDto } from '../dto/bulk-submit-chapters.dto.js';
import { CreateChapterDto } from '../dto/create-chapter.dto.js';
import { QueryChaptersDto } from '../dto/query-chapters.dto.js';
import { PublicChaptersQueryDto } from '../dto/public-chapters-query.dto.js';
import { ReorderChaptersDto } from '../dto/reorder-chapters.dto.js';
import { UpdateChapterDto } from '../dto/update-chapter.dto.js';

@ApiTags('Chapters')
@ApiBearerAuth()
@UseGuards(AuthGuard, RolesGuard)
@Controller('chapters')
export class ChaptersController {
  constructor(private readonly chaptersService: ChaptersService) { }

  @ApiOperation({
    summary: 'Tạo chương mới (Tác giả)',
    description: 'Tác giả tạo chương mới dưới dạng DRAFT hoặc gửi duyệt PENDING_REVIEW kèm cấu hình xu',
  })
  @Roles(UserRole.AUTHOR, UserRole.ADMIN)
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @CurrentUser() user: any,
    @Body() dto: CreateChapterDto,
  ) {
    const data = await this.chaptersService.createChapter(user._id, dto, user.role);

    return {
      success: true,
      message:
        dto.action === 'SUBMIT'
          ? 'Tạo chương và gửi yêu cầu phê duyệt thành công'
          : 'Lưu bản nháp chương truyện thành công',
      data,
    };
  }

  @ApiOperation({
    summary: 'Gửi duyệt hàng loạt các chương truyện (Tác giả)',
    description: 'Tác giả gửi phê duyệt cùng lúc nhiều chương truyện ở trạng thái DRAFT hoặc REJECTED',
  })
  @Roles(UserRole.AUTHOR, UserRole.ADMIN)
  @Post('bulk-submit')
  @HttpCode(HttpStatus.OK)
  async bulkSubmit(
    @CurrentUser() user: any,
    @Body() dto: BulkSubmitChaptersDto,
  ) {
    const result = await this.chaptersService.bulkSubmitChapters(
      user._id,
      dto.chapterIds,
      user.role,
    );

    return {
      success: true,
      message: result.message,
      data: result,
    };
  }

  @Roles(UserRole.AUTHOR, UserRole.ADMIN)
  @Post('bulk-withdraw')
  @HttpCode(HttpStatus.OK)
  async bulkWithdraw(@CurrentUser() user: any, @Body() dto: BulkSubmitChaptersDto) {
    const result = await this.chaptersService.bulkWithdrawChapters(user._id, dto.chapterIds, user.role);
    return { success: true, message: result.message, data: result };
  }

  @ApiOperation({
    summary: 'Lấy danh sách chương của tác phẩm',
    description: 'Lấy danh sách chương theo truyện (hỗ trợ lọc trạng thái, sắp xếp thứ tự)',
  })
  @Public()
  @Get()
  @HttpCode(HttpStatus.OK)
  async getChapters(
    @CurrentUser() user: any,
    @Query() query: QueryChaptersDto,
  ) {
    const data = await this.chaptersService.getChaptersByStory(
      user?._id,
      query,
      user?.role,
    );

    return {
      success: true,
      message: 'Lấy danh sách chương thành công',
      data,
    };
  }

  @ApiOperation({
    summary: 'Lấy danh sách chương theo slug truyện (Công khai)',
    description:
      'Danh sách chương đã phát hành liên tục tới độc giả, hỗ trợ tìm kiếm, sắp xếp và phân trang. scope=reader giữ quyền xem mục lục của chủ tác phẩm hoặc người kiểm duyệt.',
  })
  @Public()
  @Get('story/:slug')
  @HttpCode(HttpStatus.OK)
  async getChaptersBySlug(
    @CurrentUser() user: any,
    @Param('slug') slug: string,
    @Query() query: PublicChaptersQueryDto,
  ) {
    const data = await this.chaptersService.getChaptersBySlug(
      slug,
      query,
      user?._id,
      user?.role,
    );

    return {
      success: true,
      message: 'Lấy danh sách chương thành công',
      data,
    };
  }

  @ApiOperation({
    summary: 'Lấy chi tiết một chương theo slug truyện và số chương (Công khai)',
    description:
      'Trả về nội dung chương, tiêu đề, số chương, lượt xem, kèm thông tin truyện và chương trước/sau',
  })
  @Public()
  @Get('story/:slug/chapter/:chapterNumber')
  @HttpCode(HttpStatus.OK)
  async getChapterBySlugAndNumber(
    @Param('slug') slug: string,
    @Param('chapterNumber') chapterNumber: string,
    @CurrentUser() user: any,
    @Query('includeChapterList') includeChapterList?: string,
  ) {
    const data = await this.chaptersService.getChapterByStorySlugAndNumber(
      slug,
      parseInt(chapterNumber, 10),
      user?._id,
      user?.role,
      includeChapterList !== 'false',
    );

    return {
      success: true,
      message: 'Lấy nội dung chương thành công',
      data,
    };
  }

  @ApiOperation({
    summary: 'Sắp xếp lại thứ tự các chương',
    description: 'Cập nhật lại số thứ tự (chapterNumber) cho các chương trong truyện',
  })
  @Roles(UserRole.AUTHOR, UserRole.ADMIN)
  @Patch('stories/:storyId/reorder')
  @HttpCode(HttpStatus.OK)
  async reorderChapters(
    @CurrentUser() user: any,
    @Param('storyId') storyId: string,
    @Body() dto: ReorderChaptersDto,
  ) {
    const data = await this.chaptersService.reorderChapters(
      user._id,
      storyId,
      dto,
      user.role,
    );

    return {
      success: true,
      message: 'Cập nhật thứ tự chương thành công',
      data,
    };
  }

  @ApiOperation({
    summary: 'Xem thống kê các chương của tác phẩm',
  })
  @Roles(UserRole.AUTHOR, UserRole.ADMIN, UserRole.MANAGER)
  @Get('stories/:storyId/stats')
  @HttpCode(HttpStatus.OK)
  async getStoryChaptersStats(
    @CurrentUser() user: any,
    @Param('storyId') storyId: string,
  ) {
    const data = await this.chaptersService.getStoryChaptersStats(
      user._id,
      storyId,
      user.role,
    );

    return {
      success: true,
      message: 'Lấy thống kê chương thành công',
      data,
    };
  }

  @ApiOperation({
    summary: 'Lấy danh sách tất cả lịch sử chỉnh sửa chương của tác giả',
    description: 'Tác giả xem toàn bộ các bản chỉnh sửa chương có thể lọc theo truyện, chương, trạng thái',
  })
  @Roles(UserRole.AUTHOR, UserRole.ADMIN, UserRole.MANAGER)
  @Get('history')
  @HttpCode(HttpStatus.OK)
  async getAllChapterUpdatesHistory(
    @CurrentUser() user: any,
    @Query('storyId') storyId?: string,
    @Query('chapterId') chapterId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const data = await this.chaptersService.getAllChapterUpdatesHistory(
      user._id,
      user.role,
      {
        storyId,
        chapterId,
        status,
        search,
        page: page ? parseInt(page, 10) : 1,
        limit: limit ? parseInt(limit, 10) : 20,
      },
    );

    return {
      success: true,
      message: 'Lấy danh sách lịch sử sửa đổi thành công',
      data,
    };
  }

  @ApiOperation({
    summary: 'Lấy danh sách ID các chương đã mua của người dùng',
  })
  @Get('purchased')
  @HttpCode(HttpStatus.OK)
  async getPurchasedChapters(
    @CurrentUser() user: any,
    @Query('storyId') storyId?: string,
  ) {
    const data = await this.chaptersService.getPurchasedChapterIds(
      user._id,
      storyId,
    );
    return {
      success: true,
      message: 'Lấy danh sách chương đã mua thành công',
      data,
    };
  }

  @ApiOperation({
    summary: 'Lấy lịch sử mua / mở khóa chương truyện của người dùng',
  })
  @Get('purchase-history')
  @HttpCode(HttpStatus.OK)
  async getPurchaseHistory(
    @CurrentUser() user: any,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('storyId') storyId?: string,
  ) {
    const data = await this.chaptersService.getChapterPurchaseHistory(
      user._id,
      {
        page: page ? parseInt(page, 10) : undefined,
        limit: limit ? parseInt(limit, 10) : undefined,
        search,
        storyId,
      },
    );
    return {
      success: true,
      message: 'Lấy lịch sử mua chương thành công',
      data,
    };
  }

  @ApiOperation({
    summary: 'Kiểm tra trạng thái mở khóa của một chương truyện',
  })
  @Public()
  @Get(':id/unlock-status')
  @HttpCode(HttpStatus.OK)
  async checkUnlockStatus(
    @CurrentUser() user: any,
    @Param('id') id: string,
  ) {
    const data = await this.chaptersService.checkChapterUnlockStatus(
      id,
      user?._id,
      user?.role,
    );
    return {
      success: true,
      message: 'Kiểm tra trạng thái mở khóa thành công',
      data,
    };
  }

  @ApiOperation({
    summary: 'Lấy chi tiết một chương truyện',
  })
  @Public()
  @Get(':id')
  @HttpCode(HttpStatus.OK)
  async getChapterDetail(
    @CurrentUser() user: any,
    @Param('id') id: string,
  ) {
    const data = await this.chaptersService.getChapterDetail(
      id,
      user?._id,
      user?.role,
    );

    return {
      success: true,
      message: 'Lấy chi tiết chương truyện thành công',
      data,
    };
  }

  @ApiOperation({ summary: 'Ghi nhận một lần hiển thị nội dung chương cho người đọc' })
  @Public()
  @Post(':id/view')
  @HttpCode(HttpStatus.OK)
  async recordChapterView(@Param('id') id: string, @CurrentUser() user: any) {
    return {
      success: true,
      data: await this.chaptersService.recordChapterView(id, user?._id, user?.role),
    };
  }

  @ApiOperation({
    summary: 'Mua / mở khóa chương trả phí bằng Xu',
    description:
      'Trừ Xu trong ví người dùng, ghi nhận bản ghi mở khóa vào chapter_unlocks và cấp quyền sở hữu chương',
  })
  @Post(':id/unlock')
  @HttpCode(HttpStatus.OK)
  async unlockChapter(
    @CurrentUser() user: any,
    @Param('id') id: string,
  ) {
    const data = await this.chaptersService.unlockChapter(
      user._id,
      id,
      user.role,
    );

    return {
      success: true,
      message: 'Mở khóa chương truyện thành công',
      data,
    };
  }

  @ApiOperation({
    summary: 'Lấy lịch sử các bản sửa đổi của chương',
    description: 'Tác giả hoặc Quản lý xem toàn bộ các bản sửa đổi của chương truyện',
  })
  @Roles(UserRole.AUTHOR, UserRole.ADMIN, UserRole.MANAGER)
  @Get(':id/history')
  @HttpCode(HttpStatus.OK)
  async getChapterHistory(
    @CurrentUser() user: any,
    @Param('id') id: string,
  ) {
    const data = await this.chaptersService.getChapterUpdatesHistory(
      id,
      user._id,
      user.role,
    );

    return {
      success: true,
      message: 'Lấy lịch sử sửa đổi chương thành công',
      data,
    };
  }

  @ApiOperation({
    summary: 'Khôi phục một bản chỉnh sửa cũ của chương thành bản nháp mới',
    description:
      'Tạo bản nháp mới từ nội dung của bản cũ; bản khôi phục vẫn phải qua kiểm duyệt lại',
  })
  @Roles(UserRole.AUTHOR, UserRole.ADMIN)
  @Patch(':id/revisions/:revisionId/restore')
  @HttpCode(HttpStatus.OK)
  async restoreChapterRevision(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('revisionId') revisionId: string,
  ) {
    const data = await this.chaptersService.restoreChapterRevision(
      user._id,
      id,
      revisionId,
      user.role,
    );

    return {
      success: true,
      message: 'Khôi phục bản chỉnh sửa chương thành công (đang ở trạng thái nháp)',
      data,
    };
  }

  @ApiOperation({
    summary: 'Chỉnh sửa chương truyện',
    description: 'Miễn phí/trả phí và giá Xu được cập nhật trực tiếp. Tiêu đề, nội dung và ràng buộc mua chương trước của chương đã có bản chính thức được lưu thành bản sửa để gửi duyệt, bản đang phát hành giữ nguyên.',
  })
  @Roles(UserRole.AUTHOR, UserRole.ADMIN)
  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  async updateChapter(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateChapterDto,
  ) {
    const data = await this.chaptersService.updateChapter(
      user._id,
      id,
      dto,
      user.role,
    );

    return {
      success: true,
      message:
        dto.action === 'SUBMIT'
          ? 'Cập nhật và gửi yêu cầu phê duyệt chương thành công'
          : dto.action === 'WITHDRAW'
            ? 'Đã rút bản chỉnh sửa chương về trạng thái nháp'
            : dto.action === 'DISCARD_UPDATE'
              ? 'Đã hủy bản chỉnh sửa chương'
              : 'Cập nhật chương truyện thành công',
      data,
    };
  }

  @ApiOperation({
    summary: 'Xóa chương truyện',
    description: 'Xóa chương ở trạng thái DRAFT hoặc PENDING_REVIEW. Không xóa trực tiếp chương PUBLISHED.',
  })
  @Roles(UserRole.AUTHOR, UserRole.ADMIN)
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  async deleteChapter(
    @CurrentUser() user: any,
    @Param('id') id: string,
  ) {
    const data = await this.chaptersService.deleteChapter(
      user._id,
      id,
      user.role,
    );

    return {
      success: true,
      message: data.message,
    };
  }
}
