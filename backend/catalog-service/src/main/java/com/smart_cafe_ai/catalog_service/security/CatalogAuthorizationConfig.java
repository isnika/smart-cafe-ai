package com.smart_cafe_ai.catalog_service.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.*;

@Configuration
@RequiredArgsConstructor
public class CatalogAuthorizationConfig implements WebMvcConfigurer {
    private final CatalogAccess access;
    private final InternalAccess internal;

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
                if(handler instanceof HandlerMethod method && (method.hasMethodAnnotation(InternalOnly.class) ||
                        method.getBeanType().isAnnotationPresent(InternalOnly.class))) internal.require(request.getHeader("X-Service-Key"));
                if (handler instanceof HandlerMethod method && method.hasMethodAnnotation(StaffReadable.class)
                        && "GET".equalsIgnoreCase(request.getMethod())
                        && access.isStaff(request.getHeader("Authorization"))) return true;
                if (handler instanceof HandlerMethod method &&
                        (method.hasMethodAnnotation(ManagerOnly.class) ||
                         method.getBeanType().isAnnotationPresent(ManagerOnly.class))) {
                    // Authenticate before request-body conversion and validation.
                    String userId = access.requireManager(request.getHeader("Authorization"));
                    request.setAttribute(CatalogActor.ATTRIBUTE, new CatalogActor(userId, request.getRemoteAddr()));
                }
                return true;
            }
        });
    }
}

