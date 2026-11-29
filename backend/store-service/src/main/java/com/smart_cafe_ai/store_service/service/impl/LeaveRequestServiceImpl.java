package com.smart_cafe_ai.store_service.service.impl;

import com.smart_cafe_ai.store_service.dto.leaverequest.LeaveRequestCreateRequest;
import com.smart_cafe_ai.store_service.dto.leaverequest.LeaveRequestDecisionRequest;
import com.smart_cafe_ai.store_service.dto.leaverequest.LeaveRequestResponse;
import com.smart_cafe_ai.store_service.entity.LeaveRequest;
import com.smart_cafe_ai.store_service.entity.Schedule;
import com.smart_cafe_ai.store_service.entity.StaffProfile;
import com.smart_cafe_ai.store_service.enums.LeaveStatus;
import com.smart_cafe_ai.store_service.enums.LeaveType;
import com.smart_cafe_ai.store_service.enums.ScheduleStatus;
import com.smart_cafe_ai.store_service.exception.BusinessException;
import com.smart_cafe_ai.store_service.exception.ResourceNotFoundException;
import com.smart_cafe_ai.store_service.repository.LeaveRequestRepository;
import com.smart_cafe_ai.store_service.repository.ScheduleRepository;
import com.smart_cafe_ai.store_service.repository.StaffProfileRepository;
import com.smart_cafe_ai.store_service.service.LeaveRequestService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class LeaveRequestServiceImpl implements LeaveRequestService {

    private final LeaveRequestRepository leaveRequestRepository;
    private final StaffProfileRepository staffProfileRepository;
    private final ScheduleRepository scheduleRepository;
    private final com.smart_cafe_ai.store_service.repository.TimekeepingRepository timekeepingRepository;
    private final com.smart_cafe_ai.store_service.security.BranchScope branchScope;

    @Override
    @Transactional
    public LeaveRequestResponse createLeaveRequest(String userId, LeaveRequestCreateRequest request) {
        StaffProfile staff = staffProfileRepository.findByUserId(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Hồ sơ nhân viên cho tài khoản", userId));
        staff = staffProfileRepository.lockById(staff.getId()).orElseThrow();

        if (request.getEndDate().isBefore(request.getStartDate())) {
            throw new BusinessException("INVALID_LEAVE_DATES", "Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu");
        }
        if (request.getStartDate().isBefore(LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh"))))
            throw new BusinessException("PAST_LEAVE", "Không thể xin nghỉ trong quá khứ");
        if (request.getReason() == null || request.getReason().isBlank())
            throw new BusinessException("EMPTY_REASON", "Lý do nghỉ không được để trống");

        if (!leaveRequestRepository.lockOverlappingLeave(staff.getId(), request.getStartDate(), request.getEndDate()).isEmpty()) {
            throw new BusinessException("OVERLAPPING_LEAVE_REQUEST", "Đã có đơn nghỉ phép đang chờ duyệt hoặc đã duyệt trong khoảng thời gian này");
        }

        LeaveRequest leaveRequest = LeaveRequest.builder()
                .staff(staff)
                .leaveType(request.getLeaveType() != null ? request.getLeaveType() : LeaveType.Annual)
                .startDate(request.getStartDate())
                .endDate(request.getEndDate())
                .reason(request.getReason())
                .status(LeaveStatus.Pending)
                .createdAt(LocalDateTime.now())
                .updatedAt(LocalDateTime.now())
                .build();

        LeaveRequest saved = leaveRequestRepository.save(leaveRequest);
        return response(saved);
    }

    @Override
    @Transactional(readOnly = true)
    public List<LeaveRequestResponse> getMyLeaveRequests(String userId, LeaveStatus status) {
        StaffProfile staff = staffProfileRepository.findByUserId(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Hồ sơ nhân viên cho tài khoản", userId));

        List<LeaveRequest> requests;
        if (status != null) {
            requests = leaveRequestRepository.findAllByStaffIdAndStatus(staff.getId(), status);
        } else {
            requests = leaveRequestRepository.findAllByStaffId(staff.getId());
        }

        return requests.stream()
                .map(this::response)
                .collect(Collectors.toList());
    }

    @Override
    @Transactional
    public LeaveRequestResponse cancelLeaveRequest(Long id, String userId) {
        StaffProfile staff = staffProfileRepository.findByUserId(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Hồ sơ nhân viên cho tài khoản", userId));

        LeaveRequest leaveRequest = lockLeave(id);

        if (!leaveRequest.getStaff().getId().equals(staff.getId())) {
            throw new BusinessException("FORBIDDEN", "Bạn không có quyền hủy đơn nghỉ của nhân viên khác");
        }

        if (leaveRequest.getStatus() != LeaveStatus.Pending) {
            throw new BusinessException("CANNOT_CANCEL_LEAVE", "Chỉ có thể hủy đơn nghỉ khi đang ở trạng thái Pending");
        }

        leaveRequest.setStatus(LeaveStatus.Cancelled);
        leaveRequest.setUpdatedAt(LocalDateTime.now());
        LeaveRequest saved = leaveRequestRepository.save(leaveRequest);
        return response(saved);
    }

    @Override
    @Transactional(readOnly = true)
    public List<LeaveRequestResponse> getLeaveRequests(Integer branchId, Long staffId, LeaveStatus status) {
        List<LeaveRequest> requests = leaveRequestRepository.findLeaveRequestsFiltered(branchScope.restrict(branchId), staffId, status);
        return requests.stream()
                .map(this::response)
                .collect(Collectors.toList());
    }

    @Override
    @Transactional
    public LeaveRequestResponse decideLeaveRequest(Long id, String approverUserId, LeaveRequestDecisionRequest request) {
        LeaveRequest leaveRequest = lockLeave(id);
        branchScope.check(leaveRequest.getStaff().getBranch().getId());

        if (leaveRequest.getStatus() != LeaveStatus.Pending) {
            throw new BusinessException("LEAVE_ALREADY_DECIDED", "Đơn nghỉ này đã được xử lý và không còn ở trạng thái Pending");
        }

        StaffProfile approver = staffProfileRepository.findByUserId(approverUserId)
                .orElseThrow(() -> new ResourceNotFoundException("Hồ sơ quản lý", approverUserId));

        if (approver.getId().equals(leaveRequest.getStaff().getId())) {
            throw new BusinessException("SELF_APPROVAL_NOT_ALLOWED", "Quản lý không thể tự phê duyệt đơn nghỉ phép của chính mình");
        }

        if (request.getStatus() != LeaveStatus.Approved && request.getStatus() != LeaveStatus.Rejected) {
            throw new BusinessException("INVALID_DECISION_STATUS", "Trạng thái phê duyệt phải là Approved hoặc Rejected");
        }
        if (request.getStatus() == LeaveStatus.Rejected && (request.getDecisionNote() == null || request.getDecisionNote().isBlank()))
            throw new BusinessException("REJECTION_REASON_REQUIRED", "Cần nhập lý do từ chối");

        leaveRequest.setStatus(request.getStatus());
        leaveRequest.setApproverStaff(approver);
        leaveRequest.setReviewedAt(LocalDateTime.now());
        leaveRequest.setUpdatedAt(LocalDateTime.now());
        leaveRequest.setDecisionNote(request.getStatus() == LeaveStatus.Rejected ? request.getDecisionNote().trim() : null);

        // APP RULE: Khi duyệt Approved, cập nhật tất cả lịch làm việc trong khoảng sang Leave
        if (request.getStatus() == LeaveStatus.Approved) {
            List<Schedule> matchingSchedules = scheduleRepository.findForOverlap(
                    leaveRequest.getStaff().getId(), leaveRequest.getStartDate(), leaveRequest.getEndDate()
            );
            List<Schedule> assigned = matchingSchedules.stream().filter(s -> s.getStatus() == ScheduleStatus.Scheduled).toList();
            if (!assigned.isEmpty() && !request.isConfirmAffectedShifts())
                throw new BusinessException("CONFIRM_AFFECTED_SHIFTS", "Cần xác nhận các ca bị ảnh hưởng trước khi duyệt");
            LocalDateTime now = LocalDateTime.now(ZoneId.of("Asia/Ho_Chi_Minh"));
            for (Schedule schedule : matchingSchedules) {
                if (schedule.getStatus() == ScheduleStatus.Cancelled || schedule.getStatus() == ScheduleStatus.Leave) continue;
                if (schedule.getStatus() != ScheduleStatus.Scheduled || !schedule.getWorkDate().atTime(schedule.getShift().getStartTime().toLocalTime()).isAfter(now) || timekeepingRepository.findByScheduleId(schedule.getId()).isPresent())
                    throw new BusinessException("SHIFT_REQUIRES_MANUAL_REVIEW", "Có ca đã bắt đầu hoặc hoàn thành; cần xử lý riêng trước khi duyệt");
                schedule.setStatus(ScheduleStatus.Leave);
                scheduleRepository.save(schedule);
            }
        }

        LeaveRequest saved = leaveRequestRepository.save(leaveRequest);
        return response(saved);
    }

    private LeaveRequest lockLeave(Long id) {
        Long staffId = leaveRequestRepository.findStaffIdById(id).orElseThrow(() -> new ResourceNotFoundException("Đơn nghỉ phép", id));
        staffProfileRepository.lockById(staffId).orElseThrow(() -> new ResourceNotFoundException("Nhân viên", staffId));
        return leaveRequestRepository.lockById(id).orElseThrow(() -> new ResourceNotFoundException("Đơn nghỉ phép", id));
    }

    private LeaveRequestResponse response(LeaveRequest leave) {
        LeaveRequestResponse result = LeaveRequestResponse.fromEntity(leave);
        result.setAffectedSchedules(scheduleRepository.findAllByStaffIdAndWorkDateBetween(leave.getStaff().getId(), leave.getStartDate(), leave.getEndDate()).stream()
                .filter(s -> s.getStatus() != ScheduleStatus.Cancelled)
                .map(com.smart_cafe_ai.store_service.dto.schedule.ScheduleResponse::fromEntity).toList());
        return result;
    }
}
