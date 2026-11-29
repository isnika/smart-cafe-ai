package com.smart_cafe_ai.store_service.service;

import com.smart_cafe_ai.store_service.dto.leaverequest.*;
import com.smart_cafe_ai.store_service.entity.*;
import com.smart_cafe_ai.store_service.enums.*;
import com.smart_cafe_ai.store_service.exception.BusinessException;
import com.smart_cafe_ai.store_service.repository.*;
import com.smart_cafe_ai.store_service.security.BranchScope;
import com.smart_cafe_ai.store_service.service.impl.LeaveRequestServiceImpl;
import org.junit.jupiter.api.Test;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class LeaveRulesTest {
    LeaveRequestRepository leaves = mock(LeaveRequestRepository.class);
    StaffProfileRepository profiles = mock(StaffProfileRepository.class);
    ScheduleRepository schedules = mock(ScheduleRepository.class);
    TimekeepingRepository timekeeping = mock(TimekeepingRepository.class);
    BranchScope scope = mock(BranchScope.class);
    LeaveRequestServiceImpl service = new LeaveRequestServiceImpl(leaves, profiles, schedules, timekeeping, scope);
    StaffProfile employee = StaffProfile.builder().id(1L).branch(Branch.builder().id(1).build()).build();
    LocalDate tomorrow = LocalDate.now(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).plusDays(1);

    void employee() {
        when(profiles.findByUserId("employee")).thenReturn(Optional.of(employee));
        when(profiles.lockById(1L)).thenReturn(Optional.of(employee));
        when(leaves.save(any())).thenAnswer(i -> i.getArgument(0));
    }

    @Test void acceptsOneDayAndRejectsPastOrOverlappingRequests() {
        employee();
        LeaveRequestCreateRequest input = LeaveRequestCreateRequest.builder().startDate(tomorrow).endDate(tomorrow).reason("Personal").build();
        assertDoesNotThrow(() -> service.createLeaveRequest("employee", input));
        input.setStartDate(tomorrow.minusDays(2));
        assertThrows(BusinessException.class, () -> service.createLeaveRequest("employee", input));
        input.setStartDate(tomorrow);
        when(leaves.lockOverlappingLeave(1L, tomorrow, tomorrow)).thenReturn(List.of(LeaveRequest.builder().build()));
        assertThrows(BusinessException.class, () -> service.createLeaveRequest("employee", input));
    }

    @Test void rejectionRequiresReasonAndProcessedRequestCannotBeCancelled() {
        employee();
        LeaveRequest leave = LeaveRequest.builder().id(7L).staff(employee).status(LeaveStatus.Pending).startDate(tomorrow).endDate(tomorrow).build();
        when(leaves.findStaffIdById(7L)).thenReturn(Optional.of(1L));
        when(leaves.lockById(7L)).thenReturn(Optional.of(leave));
        StaffProfile manager = StaffProfile.builder().id(2L).build();
        when(profiles.findByUserId("manager")).thenReturn(Optional.of(manager));
        LeaveRequestDecisionRequest decision = LeaveRequestDecisionRequest.builder().status(LeaveStatus.Rejected).build();
        assertThrows(BusinessException.class, () -> service.decideLeaveRequest(7L, "manager", decision));
        leave.setStatus(LeaveStatus.Approved);
        assertThrows(BusinessException.class, () -> service.cancelLeaveRequest(7L, "employee"));
        verify(leaves, never()).save(any());
    }
}
