package com.smart_cafe_ai.catalog_service.security;

import java.lang.annotation.*;

@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface StaffReadable {}
